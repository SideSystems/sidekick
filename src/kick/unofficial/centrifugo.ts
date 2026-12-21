import type { SocketLike } from "@/lib/kickSocket";

/**
 * UNDOCUMENTED: the client side of Kick's Centrifugo JSON protocol, for any socket that speaks it (the chat's, the signed-in user's).
 * Numbered commands get replies with the same id; several frames may share one message, one per line. The server pings with `{}`
 * and wants `{}` back. An unknown command closes the socket (3501), so only commands known to work are sent.
 */

/**
 * Kick's Centrifugo server answers a WebSocket upgrade with 403 unless its Origin is kick.com's or absent (checked 2026-11-12: Origin
 * http://localhost:1420 and http://tauri.localhost both 403, https://kick.com and none 101). A WebView2 socket always carries the app's
 * own origin and the page can't change it, so from the webview Centrifugo never connects (close code 1006) and Pusher, which checks
 * nothing, would be used. The socket is therefore opened by the Rust side (`KickSocket`, realtime_socket.rs), which sends kick.com as
 * the Origin. Turning this off sends everything back to Pusher (and leaves the user's own channels unread) if Kick ever closes that.
 */
export const CENTRIFUGO_REACHABLE = true;

/** How often the connection is timed with a ping, for the ping shown in SideChat. */
const PING_EVERY_MS = 10_000;
/** The connection token is renewed this long before it runs out. */
const TOKEN_REFRESH_EARLY_MS = 60_000;

/** A channel to subscribe. A private one needs a token of its own, which is fetched when the socket opens. */
export interface CentrifugoChannel {
  name: string;
  token?: () => Promise<string>;
}

export interface CentrifugoCallbacks {
  /** A fresh connection token, for the renewal before the current one runs out. */
  refreshToken(): Promise<string>;
  /** Connected; `pingSeconds` is how often the server pings, if it said. */
  onConnected(pingSeconds: number | null): void;
  /** Any frame came in: the caller's quiet watchdog lives on this. */
  onActivity(): void;
  onSubscribed(channel: string): void;
  onSubscribeFailed(channel: string): void;
  onPublication(channel: string, event: string, data: unknown): void;
  onPing?(ms: number): void;
  /** The session can't go on; `switchProvider` asks the caller to try the other provider next. */
  onDead(reason: string, switchProvider: boolean): void;
}

/** The frames of one message: junk lines are skipped, `{}` (the server's ping) is kept. */
export function parseCentrifugoFrames(raw: string): Record<string, unknown>[] {
  const frames: Record<string, unknown>[] = [];
  for (const line of raw.split("\n")) {
    if (!line) continue;
    try {
      const frame: unknown = JSON.parse(line);
      if (typeof frame === "object" && frame !== null) frames.push(frame as Record<string, unknown>);
    } catch {
      // Not a frame.
    }
  }
  return frames;
}

/**
 * Drives `ws` once it opens: connect, subscribe, answer pings, time the round trip, renew the token. The caller owns the socket,
 * the quiet watchdog and the reconnecting; `dispose()` stops every timer here and ignores anything the socket still says.
 */
export function speakCentrifugo(
  ws: SocketLike,
  connectToken: string,
  channels: readonly CentrifugoChannel[],
  callbacks: CentrifugoCallbacks,
): { dispose(): void } {
  let nextId = 1;
  let disposed = false;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /** A private subscription expires after its token's ttl (an hour on Kick) and is renewed on a timer of its own. */
  const subRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const replies = new Map<number, (reply: Record<string, unknown>) => void>();
  const command = (body: Record<string, unknown>, onReply: (reply: Record<string, unknown>) => void = () => undefined) => {
    const id = nextId++;
    if (replies.size >= 64) {
      const oldest = replies.keys().next().value;
      if (oldest !== undefined) replies.delete(oldest);
    }
    replies.set(id, onReply);
    return JSON.stringify({ id, ...body });
  };
  const dead = (reason: string, switchProvider = false) => {
    if (disposed) return;
    callbacks.onDead(reason, switchProvider);
  };

  // Centrifugo has no ping command; `presence_stats` is "not available" on Kick and answered at once, which times the trip.
  const ping = () => {
    const sentAt = Date.now();
    ws.send(command({ presence_stats: { channel: channels[0]?.name } }, () => callbacks.onPing?.(Date.now() - sentAt)));
  };

  const scheduleRefresh = (ttlSeconds: unknown) => {
    clearTimeout(refreshTimer);
    if (typeof ttlSeconds !== "number") return;
    refreshTimer = setTimeout(
      () =>
        void callbacks.refreshToken().then(
          (fresh) => {
            if (disposed) return;
            ws.send(
              command({ refresh: { token: fresh } }, (reply) =>
                reply.error ? dead("token refresh refused") : scheduleRefresh((reply.refresh as { ttl?: unknown } | undefined)?.ttl),
              ),
            );
          },
          () => dead("token refresh failed"),
        ),
      Math.max(0, ttlSeconds * 1000 - TOKEN_REFRESH_EARLY_MS),
    );
  };

  const scheduleSubRefresh = (channel: CentrifugoChannel, ttlSeconds: unknown) => {
    clearTimeout(subRefreshTimers.get(channel.name));
    if (typeof ttlSeconds !== "number" || !channel.token) return;
    const fetchToken = channel.token;
    subRefreshTimers.set(
      channel.name,
      setTimeout(
        () =>
          void fetchToken().then(
            (fresh) => {
              if (disposed) return;
              ws.send(
                command({ sub_refresh: { channel: channel.name, token: fresh } }, (reply) =>
                  reply.error
                    ? dead(`subscription renewal refused: ${channel.name}`)
                    : scheduleSubRefresh(channel, (reply.sub_refresh as { ttl?: unknown } | undefined)?.ttl),
                ),
              );
            },
            () => dead(`subscription token failed: ${channel.name}`),
          ),
        Math.max(0, ttlSeconds * 1000 - TOKEN_REFRESH_EARLY_MS),
      ),
    );
  };

  const subscribe = (channel: CentrifugoChannel, token?: string) =>
    command({ subscribe: { channel: channel.name, ...(token !== undefined && { token }) } }, (reply) => {
      if (reply.error) return callbacks.onSubscribeFailed(channel.name);
      scheduleSubRefresh(channel, (reply.subscribe as { ttl?: unknown } | undefined)?.ttl);
      callbacks.onSubscribed(channel.name);
    });

  ws.addEventListener("open", () => {
    const connect = command({ connect: { token: connectToken, name: "js" } }, (reply) => {
      const info = reply.connect as { ping?: unknown; ttl?: unknown } | undefined;
      if (reply.error || !info) return dead("connect refused", true);
      callbacks.onConnected(typeof info.ping === "number" ? info.ping : null);
      scheduleRefresh(info.ttl);
      clearInterval(pingTimer);
      pingTimer = setInterval(ping, PING_EVERY_MS);
      ping();
    });
    ws.send([connect, ...channels.filter((c) => !c.token).map((c) => subscribe(c))].join("\n"));
    // A private channel is subscribed as soon as its own token is here.
    for (const channel of channels) {
      if (!channel.token) continue;
      channel.token().then(
        (token) => !disposed && ws.send(subscribe(channel, token)),
        () => !disposed && callbacks.onSubscribeFailed(channel.name),
      );
    }
  });

  ws.addEventListener("message", (message: { data: unknown }) => {
    if (disposed || typeof message.data !== "string") return;
    callbacks.onActivity();
    for (const frame of parseCentrifugoFrames(message.data)) {
      if (disposed) return; // A reply above ended the session.
      if (Object.keys(frame).length === 0) {
        ws.send("{}");
        continue;
      }
      if (typeof frame.id === "number") {
        const onReply = replies.get(frame.id);
        replies.delete(frame.id);
        onReply?.(frame);
        continue;
      }
      const push = frame.push as { channel?: unknown; pub?: { data?: { event?: unknown; data?: unknown } } } | undefined;
      const { event, data } = push?.pub?.data ?? {};
      if (typeof push?.channel === "string" && typeof event === "string") callbacks.onPublication(push.channel, event, data);
    }
  });

  return {
    dispose() {
      disposed = true;
      clearInterval(pingTimer);
      clearTimeout(refreshTimer);
      for (const timer of subRefreshTimers.values()) clearTimeout(timer);
      subRefreshTimers.clear();
      replies.clear();
    },
  };
}
