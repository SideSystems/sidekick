/**
 * 7TV EventAPI: tells us when a channel's emote set changes (an emote added,
 * removed or renamed), so the picker and chat pick it up without a reload.
 */
const EVENTS_URL = "wss://events.7tv.io/v3";
const OP_DISPATCH = 0;
const OP_HELLO = 1;
const OP_RECONNECT = 4;
const OP_SUBSCRIBE = 35;
const RECONNECT_MS = [2_000, 5_000, 15_000, 30_000];
const DEFAULT_HEARTBEAT_MS = 45_000;

/**
 * Subscribes to `emote_set.update` for one set; returns a function that disconnects. `onLive` reports whether
 * the live connection is up (subscribed), for the status in the chat header. `onReconnect` fires when a dropped
 * socket comes back so the caller can resync any changes missed while offline.
 */
export function watchSevenTvSet(
  emoteSetId: string,
  onChange: (body: unknown) => void,
  onLive?: (live: boolean) => void,
  onReconnect?: () => void,
): () => void {
  let socket: WebSocket | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let heartbeatMs = DEFAULT_HEARTBEAT_MS;
  let connectedOnce = false;
  let disposed = false;

  const armWatchdog = (current: WebSocket) => {
    clearTimeout(watchdog);
    // 7TV sends OP_HEARTBEAT every heartbeat_interval; silence past 1.5× means a half-open socket.
    watchdog = setTimeout(
      () => {
        if (!disposed && socket === current) current.close();
      },
      Math.round(heartbeatMs * 1.5),
    );
  };

  const connect = () => {
    if (disposed) return;
    const current = new WebSocket(EVENTS_URL);
    socket = current;
    current.addEventListener("message", (event) => {
      if (disposed || socket !== current) return;
      let message: { op?: number; d?: { type?: string; body?: unknown; heartbeat_interval?: number } };
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      if (message.op === OP_HELLO) {
        attempt = 0;
        if (typeof message.d?.heartbeat_interval === "number" && message.d.heartbeat_interval >= 5_000) {
          heartbeatMs = message.d.heartbeat_interval;
        }
        armWatchdog(current);
        current.send(JSON.stringify({ op: OP_SUBSCRIBE, d: { type: "emote_set.update", condition: { object_id: emoteSetId } } }));
        onLive?.(true);
        if (connectedOnce) onReconnect?.();
        connectedOnce = true;
      } else {
        armWatchdog(current);
        if (message.op === OP_DISPATCH && message.d?.type === "emote_set.update") {
          onChange(message.d.body);
        } else if (message.op === OP_RECONNECT) {
          current.close();
        }
      }
    });
    current.addEventListener("close", () => {
      if (disposed || socket !== current) return;
      clearTimeout(watchdog);
      onLive?.(false);
      const delay = RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)] ?? 30_000;
      attempt += 1;
      timer = setTimeout(connect, delay);
    });
  };

  connect();
  return () => {
    disposed = true;
    clearTimeout(timer);
    clearTimeout(watchdog);
    socket?.close();
  };
}
