/**
 * UNDOCUMENTED: the signed-in user's own realtime channels on Kick's Centrifugo server, the ones kick.com listens on for a toast when
 * someone they follow goes live (`private-userfeed.<id>`) and for their channel points moving (`private-channelpoints-<id>`).
 * Used only to refetch sooner: the polls stay, so a refused or dropped connection costs nothing but the delay.
 */
import { call } from "@/lib/ipc";
import { KickSocket, type SocketLike } from "@/lib/kickSocket";
import { logInfo, logToFile } from "@/lib/logger";
import { speakCentrifugo } from "./centrifugo";

const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 60_000;
/** After a refused subscription the next try waits at least this long: a refusal won't pass by being asked sooner. */
const REFUSED_WAIT_MS = 30_000;
/** Refused this many times in a row, Kick doesn't want this client on these channels: stop for the session. */
const MAX_REFUSALS = 3;
/** The server pings every `ping` seconds; this much slack on top before a silent socket counts as dead. */
const PING_SLACK_MS = 15_000;
const DEFAULT_QUIET_MS = 120_000;

const webapp = (path: string, body: unknown, auth: "auto" | "user") =>
  call<unknown>("kick_request", { request: { api: "webapp", method: "POST", path, query: [], body, auth } });

/** What an event on the user's channels asks the app to refetch. */
export function userRealtimeAction(event: string): "live-follows" | "channel-points" | null {
  // Kick names some events with their PHP class (`App\Events\…`) and some without.
  switch (event.replace(/^App\\Events\\/, "")) {
    case "NotifyFollowersStreamHasStarted":
      return "live-follows";
    case "PointsUpdated":
      return "channel-points";
    default:
      return null;
  }
}

/** The Kick user id a connection token is for; null for a guest's or anything unreadable. */
export function userIdFromToken(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const { sub } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: unknown };
    return typeof sub === "string" && /^\d{1,12}$/.test(sub) ? Number(sub) : null;
  } catch {
    return null;
  }
}

/** 1 s, doubling, to a minute. */
export const userBackoff = (attempt: number) => Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);

const tokenOf = (raw: unknown): string | null => {
  const token = (raw as { data?: { token?: unknown } } | undefined)?.data?.token;
  return typeof token === "string" && token !== "" ? token : null;
};

/**
 * Keeps one socket to the user's two private channels open until disposed, reconnecting with backoff. It opens nothing when Kick
 * gives no Centrifugo server or the connection token isn't a signed-in user's. `onEvent` gets every event pushed on either channel; `onStatus` says whether pushes are flowing.
 */
export function connectUserRealtime(handlers: {
  onEvent(channel: string, event: string, data: unknown): void;
  onStatus?(connected: boolean): void;
}): { dispose(): void } {
  const clientId = crypto.randomUUID();
  let disposed = false;
  let attempt = 0;
  let refusals = 0;
  let socket: SocketLike | null = null;
  let session: { dispose(): void } | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let quietMs = DEFAULT_QUIET_MS;

  const connectionToken = async () => {
    const token = tokenOf(await webapp("/api/v1/realtime/auth/connection", { client_id: clientId }, "user"));
    if (!token) throw new Error("Kick gave no realtime token");
    return token;
  };

  const teardown = () => {
    handlers.onStatus?.(false);
    clearTimeout(reconnectTimer);
    clearTimeout(quietTimer);
    session?.dispose();
    session = null;
    const ws = socket;
    socket = null;
    ws?.close();
  };

  const retry = (minWaitMs = 0) => {
    if (disposed) return;
    const wait = Math.max(minWaitMs, userBackoff(attempt));
    attempt += 1;
    reconnectTimer = setTimeout(() => void open(), wait);
  };

  const drop = (reason: string, minWaitMs = 0) => {
    logToFile("warn", `user realtime dropped: ${reason}`);
    teardown();
    retry(minWaitMs);
  };

  const resetQuiet = () => {
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => drop("silent"), quietMs);
  };

  async function open() {
    if (disposed) return;
    let url: string | undefined;
    let token: string;
    let userId: number | null;
    try {
      const raw = await webapp(
        "/api/v1/realtime/connection",
        {
          client: { id: clientId, type: "web" },
          capabilities: { accepted_providers: [{ provider: "pusher" }, { provider: "centrifugo" }] },
        },
        "auto",
      );
      const connections = (raw as { data?: { connections?: { provider?: string; credentials?: { url?: unknown } }[] } })?.data?.connections;
      const found = connections?.find((c) => c.provider === "centrifugo")?.credentials?.url;
      url = typeof found === "string" && found.startsWith("wss://") ? found : undefined;
      token = await connectionToken();
      userId = userIdFromToken(token);
    } catch {
      retry();
      return;
    }
    if (disposed) return;
    if (!url) {
      logInfo("user realtime: Kick offers no Centrifugo server, the polls cover it");
      return;
    }
    if (userId === null) {
      logInfo("user realtime: not signed in to kick.com, the polls cover it");
      return;
    }
    const channelToken = (channel: string) => async () => {
      const fresh = tokenOf(await webapp("/api/v1/realtime/auth/channel", { channel }, "user"));
      if (!fresh) throw new Error("Kick gave no channel token");
      return fresh;
    };
    const names = [`private-userfeed.${userId}`, `private-channelpoints-${userId}`];
    const ws = new KickSocket(url);
    socket = ws;
    quietMs = DEFAULT_QUIET_MS;
    ws.addEventListener("close", () => {
      if (socket !== ws || disposed) return;
      drop("closed by the server");
    });
    session = speakCentrifugo(
      ws,
      token,
      names.map((name) => ({ name, token: channelToken(name) })),
      {
        refreshToken: connectionToken,
        onConnected: (pingSeconds) => {
          if (pingSeconds !== null) quietMs = pingSeconds * 1000 + PING_SLACK_MS;
          resetQuiet();
        },
        onActivity: resetQuiet,
        onSubscribed: () => {
          attempt = 0;
          refusals = 0;
          logInfo(`user realtime connected (user ${userId})`);
          handlers.onStatus?.(true);
        },
        onSubscribeFailed: (name) => {
          refusals += 1;
          if (refusals >= MAX_REFUSALS) {
            logToFile("warn", `user realtime: Kick refused ${name} ${refusals} times, falling back to polls`);
            teardown();
            return;
          }
          drop(`subscribe refused: ${name}`, REFUSED_WAIT_MS);
        },
        onPublication: (channel, event, data) => handlers.onEvent(channel, event, data),
        onDead: (reason) => socket === ws && drop(reason),
      },
    );
  }

  // A tick later: disposed at once (StrictMode's double mount in development), it asks Kick for no token.
  reconnectTimer = setTimeout(() => void open(), 0);
  return {
    dispose() {
      disposed = true;
      teardown();
    },
  };
}
