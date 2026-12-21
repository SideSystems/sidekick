/**
 * UNDOCUMENTED: Kick's website reads chat over a public realtime socket. Kick's official chat events are webhook-only,
 * which a desktop client can't receive, so this is the only viable live-read path today. Kick hands out one of two
 * providers per chatroom: Centrifugo (what kick.com itself uses now) or the older Pusher (protocol 7). Both carry the same
 * channels and the same `{event, data}` envelopes; no auth is needed for public chatrooms (Centrifugo takes a guest token).
 * Pusher's protocol is confined to this file; Centrifugo's lives in centrifugo.ts.
 */
import type { ChatSource, ChatSourceHandlers, RaidTarget } from "@/kick/types";
import { call } from "@/lib/ipc";
import { KickSocket, type SocketLike } from "@/lib/kickSocket";
import { logInfo, logToFile } from "@/lib/logger";
import { CENTRIFUGO_REACHABLE, speakCentrifugo } from "./centrifugo";
import { toChatEvent, toRaidTarget } from "./chatPayloads";

/** Last known Pusher app, used when the lookup fails. Kick rotates it, so the lookup is the source of truth. */
const FALLBACK_APP: RealtimeApp = { provider: "pusher", appKey: "34bf7a0ff419a2a775b9", cluster: "us2" };

type RealtimeApp = { provider: "pusher"; appKey: string; cluster: string } | { provider: "centrifugo"; url: string };

const webapp = (path: string, body: unknown) =>
  call<unknown>("kick_request", { request: { api: "webapp", method: "POST", path, query: [], body, auth: "auto" } });

/**
 * The app to connect to out of Kick's answer; a provider that wasn't asked for is skipped even if Kick offers it (a Centrifugo entry
 * must not be opened while it can't connect), and null means nothing usable.
 */
export function pickRealtimeApp(raw: unknown, allowCentrifugo: boolean): RealtimeApp | null {
  const connections = (raw as { data?: { connections?: { provider?: string; credentials?: Record<string, unknown> }[] } } | undefined)?.data
    ?.connections;
  for (const c of connections ?? []) {
    const { app_key, cluster, url } = c.credentials ?? {};
    if (allowCentrifugo && c.provider === "centrifugo" && typeof url === "string" && url.startsWith("wss://"))
      return { provider: "centrifugo", url };
    if (c.provider === "pusher" && typeof app_key === "string" && typeof cluster === "string")
      return { provider: "pusher", appKey: app_key, cluster };
  }
  return null;
}

/** Kick picks the provider for the chatroom; `pusherOnly` asks for the older one (the fallback when Centrifugo misbehaves). */
async function lookupRealtimeApp(channelId: number, clientId: string, pusherOnly: boolean): Promise<RealtimeApp> {
  try {
    const raw = await webapp(`/api/v1/realtime/channels/${channelId}/chat/connection`, {
      client: { id: clientId, type: "web" },
      capabilities: { accepted_providers: pusherOnly ? [{ provider: "pusher" }] : [{ provider: "pusher" }, { provider: "centrifugo" }] },
    });
    return pickRealtimeApp(raw, !pusherOnly && CENTRIFUGO_REACHABLE) ?? FALLBACK_APP;
  } catch {
    // Fall through to the last known app.
    return FALLBACK_APP;
  }
}

/** A Centrifugo connection token: a guest one, tied to this client id. */
async function centrifugoToken(clientId: string): Promise<string> {
  const raw = await webapp("/api/v1/realtime/auth/connection", { client_id: clientId });
  const token = (raw as { data?: { token?: unknown } })?.data?.token;
  if (typeof token !== "string" || token === "") throw new Error("Kick gave no realtime token");
  return token;
}

const pusherUrl = (appKey: string, cluster: string) =>
  `wss://ws-${cluster}.pusher.com/app/${appKey}?protocol=7&client=js&version=8.4.0&flash=false`;

const DEFAULT_ACTIVITY_TIMEOUT_MS = 120_000;
const PONG_TIMEOUT_MS = 30_000;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
/** How often the connection is timed with a ping, for the ping shown in SideChat. */
const PING_EVERY_MS = 10_000;
/** Pusher close codes 4000–4099 mean "don't reconnect" (e.g. app disabled). */
const FATAL_CLOSE_CODES = { min: 4000, max: 4099 };
/** Centrifugo pings every `ping` seconds; this much slack on top before a silent socket counts as dead. */
const CENTRIFUGO_PING_SLACK_MS = 15_000;

/** Chat messages kept to learn how late they normally arrive (this PC's clock skew plus the usual delivery time). */
const LAG_WINDOW = 30;
/** Arriving this much later than usual, this many messages in a row, means the feed is stuck behind: connect again. */
const STALE_EXTRA_LAG_MS = 4_000;
const STALE_STREAK = 3;

/**
 * A socket can keep answering pings while chat messages come late or not at all, so frames alone don't prove the feed is live.
 * Compares each message's age on arrival with the best age lately seen, which cancels the PC's clock being off.
 */
export class StaleFeedWatch {
  private lags: number[] = [];
  private streak = 0;

  /** True when the feed has fallen behind; the samples are cleared so a feed that stays slow doesn't reconnect in a loop. */
  push(lagMs: number): boolean {
    this.lags.push(lagMs);
    if (this.lags.length > LAG_WINDOW) this.lags.shift();
    this.streak = lagMs - Math.min(...this.lags) > STALE_EXTRA_LAG_MS ? this.streak + 1 : 0;
    if (this.streak < STALE_STREAK) return false;
    this.reset();
    return true;
  }

  reset(): void {
    this.lags = [];
    this.streak = 0;
  }
}

/** The events on `channel.<channel id>` that mean the stream began or ended (Kick's own PHP class names, as kick.com's page matches them). */
const LIVE_CHANGE_EVENTS = ["App\\Events\\StreamerIsLive", "App\\Events\\StopStreamBroadcast"];

/** The streamer raided another channel (kick.com's JoinHostDialog listens for it on the same channel). */
const RAID_OUT_EVENT = "App\\Events\\ChatMoveToSupportedChannelEvent";

/** Goal changes on `channel_<channel id>`, without a namespace, each carrying the whole goal (kick.com's ChannelGoals listens for them). */
const GOAL_EVENTS = ["GoalCreatedEvent", "GoalUpdatedEvent", "GoalProgressUpdateEvent", "GoalAchievedEvent", "GoalCanceledEvent"];

/** A moderator switched a chat mode (slow, emotes, followers, subscribers only) on the chatroom channel. */
const RULES_EVENTS = ["App\\Events\\ChatroomUpdatedEvent", "ChatroomUpdatedEvent"];

export const isLiveChangeEvent = (event: string) => LIVE_CHANGE_EVENTS.includes(event);

/** Both providers wrap an event as `{event, data}`, the data double-encoded as a JSON string. */
function decodeData(data: unknown): unknown {
  return typeof data === "string" ? JSON.parse(data) : data;
}

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function backoffDelay(attempt: number): number {
  const exponential = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  const jitter = exponential * 0.2 * (Math.random() * 2 - 1);
  return Math.round(exponential + jitter);
}

export function connectKickChat(chatroomId: number, channelId: number, handlers: ChatSourceHandlers): ChatSource {
  const channel = `chatrooms.${chatroomId}.v2`;
  const liveChannel = `channel.${channelId}`;
  const channels = [
    channel,
    /** Channel-points redemptions arrive on the chatroom's older channel. */
    `chatroom_${chatroomId}`,
    /** Predictions are announced on their own channel. */
    `predictions-channel-${channelId}`,
    /** Kicks gifts are announced on the channel's own channel. */
    `channel_${channelId}`,
    /** Raids coming in are announced on the chatroom's unversioned channel. */
    `chatrooms.${chatroomId}`,
    /** The stream starting or ending is announced on the channel's dotted channel. */
    liveChannel,
  ];
  const clientId = crypto.randomUUID();
  let socket: SocketLike | null = null;
  let attempt = 0;
  let disposed = false;
  /** Flipped after a connection that failed or went silent, so the next one tries the other provider. */
  let pusherOnly = !CENTRIFUGO_REACHABLE;
  /** Which provider the open socket speaks, for the log. */
  let provider: "pusher" | "centrifugo" = "pusher";
  const tag = `chat socket (room ${chatroomId})`;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let activityTimer: ReturnType<typeof setTimeout> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  /** The Centrifugo session of the open socket, if it speaks that. */
  let session: { dispose(): void } | null = null;
  const staleWatch = new StaleFeedWatch();

  const clearTimers = () => {
    clearTimeout(reconnectTimer);
    clearTimeout(activityTimer);
    clearTimeout(pongTimer);
    clearInterval(pingTimer);
    session?.dispose();
    session = null;
  };

  // Detach first: closing a dead TCP connection can take minutes to emit `close`.
  const dropConnection = (reason: string, switchProvider = false) => {
    logToFile("warn", `${tag} dropped (${provider}): ${reason}${switchProvider ? ", trying the other provider" : ""}`);
    if (switchProvider && CENTRIFUGO_REACHABLE) pusherOnly = !pusherOnly;
    const ws = socket;
    socket = null;
    clearTimers();
    staleWatch.reset();
    ws?.close();
    scheduleReconnect();
  };

  function scheduleReconnect() {
    if (disposed) return;
    if (!navigator.onLine) {
      handlers.onStatus("offline");
      return; // `online` listener reconnects.
    }
    const delay = backoffDelay(attempt);
    attempt += 1;
    handlers.onStatus("reconnecting", Date.now() + delay);
    reconnectTimer = setTimeout(() => void open(), delay);
  }

  /** Any inbound frame proves liveness; after `quietMs` of nothing, `onQuiet` decides (ping and wait, or give up). */
  let quietMs = DEFAULT_ACTIVITY_TIMEOUT_MS;
  let onQuiet = () => dropConnection("silent");
  const resetActivityWatchdog = () => {
    clearTimeout(activityTimer);
    clearTimeout(pongTimer);
    activityTimer = setTimeout(() => onQuiet(), quietMs);
  };

  const subscribed = () => {
    attempt = 0;
    logInfo(`${tag} connected via ${provider}`);
    handlers.onStatus("connected");
  };

  const deliver = (frameChannel: unknown, event: unknown, data: unknown) => {
    if (typeof event !== "string" || typeof frameChannel !== "string" || !channels.includes(frameChannel)) return;
    if (frameChannel === liveChannel) {
      if (isLiveChangeEvent(event)) handlers.onLiveChange?.();
      else if (event === RAID_OUT_EVENT && handlers.onRaid) {
        let target: RaidTarget | null = null;
        try {
          target = toRaidTarget(decodeData(data));
        } catch {
          // Not JSON: nothing to offer.
        }
        if (target) handlers.onRaid(target);
      }
      return;
    }
    let decoded: unknown;
    try {
      decoded = decodeData(data);
    } catch {
      return;
    }
    if (RULES_EVENTS.includes(event)) {
      handlers.onRulesChange?.();
      return;
    }
    if (GOAL_EVENTS.includes(event)) {
      handlers.onGoal?.(decoded);
      return;
    }
    const chatEvent = toChatEvent(event, decoded);
    if (!chatEvent) return;
    handlers.onEvent(chatEvent);
    // Only real chat messages carry Kick's own time (`source`); the rest are stamped here on arrival.
    if (chatEvent.type === "message" && chatEvent.message.source !== undefined && staleWatch.push(Date.now() - chatEvent.message.createdAt))
      dropConnection("stale feed");
  };

  /** Pusher protocol 7: we ping, it pongs; it may ping us too. */
  function speakPusher(ws: SocketLike) {
    let pingSentAt = 0;
    const send = (event: string, data: unknown = {}) => ws.send(JSON.stringify({ event, data }));
    const ping = () => {
      pingSentAt = Date.now();
      send("pusher:ping");
    };
    onQuiet = () => {
      ping();
      pongTimer = setTimeout(() => dropConnection("no pong"), PONG_TIMEOUT_MS);
    };
    ws.addEventListener("message", (message: { data: unknown }) => {
      if (socket !== ws) return;
      resetActivityWatchdog();
      const frame = typeof message.data === "string" ? parseJson(message.data) : null;
      if (!frame) return;
      switch (frame.event) {
        case "pusher:connection_established": {
          const established = parseJson(typeof frame.data === "string" ? frame.data : "{}");
          if (typeof established?.activity_timeout === "number") quietMs = established.activity_timeout * 1000;
          for (const name of channels) send("pusher:subscribe", { auth: "", channel: name });
          clearInterval(pingTimer);
          pingTimer = setInterval(ping, PING_EVERY_MS);
          ping();
          return;
        }
        case "pusher_internal:subscription_succeeded":
          if (frame.channel === channel) subscribed(); // The other channels don't decide the status.
          return;
        case "pusher:ping":
          send("pusher:pong");
          return;
        case "pusher:pong":
          if (pingSentAt > 0) {
            handlers.onPing?.(Date.now() - pingSentAt);
            pingSentAt = 0;
          }
          return;
        case "pusher:error":
          return; // Errors are followed by a close frame carrying the code.
        default:
          deliver(frame.channel, frame.event, frame.data);
      }
    });
  }

  /** Centrifugo: the protocol itself lives in centrifugo.ts; this wires its callbacks to the chat's status, watchdog and delivery. */
  function speakChatCentrifugo(ws: SocketLike, token: string) {
    // The server's own pings keep a live socket chatty; silence past them means it's gone.
    onQuiet = () => dropConnection("silent");
    session = speakCentrifugo(
      ws,
      token,
      channels.map((name) => ({ name })),
      {
        refreshToken: () => centrifugoToken(clientId),
        onConnected: (pingSeconds) => {
          if (pingSeconds !== null) quietMs = pingSeconds * 1000 + CENTRIFUGO_PING_SLACK_MS;
          resetActivityWatchdog();
        },
        onActivity: resetActivityWatchdog,
        onSubscribed: (name) => name === channel && subscribed(), // The other channels don't decide the status.
        onSubscribeFailed: (name) => name === channel && dropConnection("subscribe refused", true),
        onPublication: (name, event, data) => deliver(name, event, data),
        onPing: (ms) => handlers.onPing?.(ms),
        onDead: (reason, switchProvider) => socket === ws && dropConnection(reason, switchProvider),
      },
    );
  }

  async function open() {
    if (disposed || socket) return;
    clearTimers();
    handlers.onStatus(attempt === 0 ? "connecting" : "reconnecting");
    // The token is asked alongside the lookup, not after it: one round trip to Kick fewer before chat connects.
    const tokenAsked = pusherOnly ? null : centrifugoToken(clientId);
    tokenAsked?.catch(() => undefined); // Unused when Kick answers Pusher; its failure is handled below when it matters.
    const app = await lookupRealtimeApp(channelId, clientId, pusherOnly);
    let token = "";
    if (app.provider === "centrifugo") {
      try {
        token = await (tokenAsked ?? centrifugoToken(clientId));
      } catch {
        if (disposed || socket) return;
        pusherOnly = true;
        logToFile("warn", `${tag}: no Centrifugo token, trying Pusher`);
        scheduleReconnect();
        return;
      }
    }
    if (disposed || socket) return;
    quietMs = DEFAULT_ACTIVITY_TIMEOUT_MS;
    provider = app.provider;
    // Centrifugo refuses the page's own origin, so its socket is opened by the Rust side; Pusher checks nothing.
    const ws: SocketLike = app.provider === "pusher" ? new WebSocket(pusherUrl(app.appKey, app.cluster)) : new KickSocket(app.url);
    socket = ws;
    let heardAnything = false;
    ws.addEventListener("message", () => (heardAnything = true), { once: true });
    if (app.provider === "pusher") speakPusher(ws);
    else speakChatCentrifugo(ws, token);
    ws.addEventListener("close", (event) => {
      if (socket !== ws) return;
      socket = null;
      clearTimers();
      if (disposed) return;
      logToFile("warn", `${tag} closed (${app.provider}): ${event.code} ${event.reason}`);
      if (app.provider === "pusher" && event.code >= FATAL_CLOSE_CODES.min && event.code <= FATAL_CLOSE_CODES.max) {
        // Pusher refuses for good: Centrifugo may still work.
        if (pusherOnly && CENTRIFUGO_REACHABLE) {
          pusherOnly = false;
          scheduleReconnect();
        } else handlers.onStatus("error");
        return;
      }
      // A socket that closed before saying anything didn't work at all: give the other provider a go.
      if (!heardAnything && CENTRIFUGO_REACHABLE) pusherOnly = !pusherOnly;
      scheduleReconnect();
    });
    // `error` is always followed by `close`; reconnect is handled there.
  }

  const onOnline = () => {
    if (!socket && !disposed) {
      attempt = 0;
      void open();
    }
  };
  const onOffline = () => {
    if (socket) dropConnection("offline");
  };

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  // A tick later: a chat disposed at once (React's StrictMode mounts every effect twice in development) then asks Kick for nothing,
  // instead of a second token and lookup request for every channel opened.
  reconnectTimer = setTimeout(() => void open(), 0);

  return {
    reconnect() {
      if (!disposed) dropConnection("quiet feed (history ahead)", true);
    },
    dispose() {
      disposed = true;
      clearTimers();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      const ws = socket;
      socket = null;
      ws?.close();
    },
  };
}
