import { Channel, invoke } from "@tauri-apps/api/core";

/** The part of a WebSocket the realtime code uses; a browser `WebSocket` and a `KickSocket` both fit it. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  addEventListener(type: "open", handler: () => void, options?: { once?: boolean }): void;
  addEventListener(type: "message", handler: (event: { data: unknown }) => void, options?: { once?: boolean }): void;
  addEventListener(type: "close", handler: (event: { code: number; reason: string }) => void, options?: { once?: boolean }): void;
}

type SocketEvent = { kind: "open" } | { kind: "message"; data: string } | { kind: "close"; code: number; reason: string };
type Listener = { handler: (event: never) => void; once: boolean };

/**
 * A socket to one of Kick's realtime servers, opened by the app's Rust side (`realtime_socket.rs`): those servers refuse the page's
 * own origin, and only there can the socket say it comes from kick.com. It behaves like a browser socket for `open`, `message` and
 * `close` (always exactly one, also when it never opened).
 */
export class KickSocket implements SocketLike {
  private id: number | null = null;
  private closed = false;
  /** Sent before Rust said which socket this is; it goes out, in order, as soon as it does. */
  private waiting: string[] = [];
  private listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    const channel = new Channel<SocketEvent>();
    channel.onmessage = (event) => this.dispatch(event);
    invoke<number>("realtime_open", { url, onEvent: channel }).then(
      (id) => {
        this.id = id;
        if (this.closed) return void invoke("realtime_close", { id }).catch(() => undefined);
        for (const text of this.waiting.splice(0)) this.sendNow(text);
      },
      () => this.dispatch({ kind: "close", code: 1006, reason: "" }),
    );
  }

  addEventListener(type: "open", handler: () => void, options?: { once?: boolean }): void;
  addEventListener(type: "message", handler: (event: { data: unknown }) => void, options?: { once?: boolean }): void;
  addEventListener(type: "close", handler: (event: { code: number; reason: string }) => void, options?: { once?: boolean }): void;
  addEventListener(type: "open" | "message" | "close", handler: (event: never) => void, options?: { once?: boolean }): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ handler, once: options?.once === true });
    this.listeners.set(type, list);
  }

  send(data: string): void {
    if (this.closed) return;
    if (this.id === null) this.waiting.push(data);
    else this.sendNow(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.waiting = [];
    this.listeners.clear();
    if (this.id !== null) void invoke("realtime_close", { id: this.id }).catch(() => undefined);
  }

  private sendNow(text: string) {
    // A socket that closed meanwhile refuses; its `close` event is on the way and says so.
    void invoke("realtime_send", { id: this.id, text }).catch(() => undefined);
  }

  private dispatch(event: SocketEvent) {
    // Once closed by the page, nothing more is reported; Rust's own close of it is the echo of that.
    if (this.closed && event.kind !== "close") return;
    if (event.kind === "close") {
      if (this.closed && this.id !== null) return;
      this.closed = true;
    }
    const payload =
      event.kind === "message" ? { data: event.data } : event.kind === "close" ? { code: event.code, reason: event.reason } : {};
    const list = this.listeners.get(event.kind) ?? [];
    this.listeners.set(
      event.kind,
      list.filter((l) => !l.once),
    );
    for (const { handler } of list) (handler as (e: unknown) => void)(payload);
    if (event.kind === "close") this.listeners.clear();
  }
}
