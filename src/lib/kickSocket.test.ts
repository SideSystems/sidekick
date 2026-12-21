import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { KickSocket } from "./kickSocket";

vi.mock("@tauri-apps/api/core", () => {
  class Channel<T> {
    onmessage: (event: T) => void = () => undefined;
  }
  return { Channel, invoke: vi.fn() };
});

type Event = { kind: "open" } | { kind: "message"; data: string } | { kind: "close"; code: number; reason: string };

/** Opens a socket and gives back the channel Rust would talk on, plus a way to let `realtime_open` answer. */
function open(answer: Promise<number>) {
  let channel: { onmessage(event: Event): void } | undefined;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "realtime_open") {
      channel = (args as { onEvent: { onmessage(event: Event): void } }).onEvent;
      return answer;
    }
    return undefined;
  });
  const socket = new KickSocket("wss://realtime.test.platform.kick.com/connection/websocket");
  return { socket, emit: (event: Event) => channel!.onmessage(event) };
}

describe("KickSocket", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("hands open, each message and the close to the listeners, as a browser socket would", async () => {
    const { socket, emit } = open(Promise.resolve(7));
    const seen: string[] = [];
    socket.addEventListener("open", () => seen.push("open"));
    socket.addEventListener("message", (e) => seen.push(`message ${String(e.data)}`));
    socket.addEventListener("close", (e) => seen.push(`close ${e.code} ${e.reason}`));
    await Promise.resolve();
    emit({ kind: "open" });
    emit({ kind: "message", data: "{}" });
    emit({ kind: "close", code: 3501, reason: "bad request" });
    expect(seen).toEqual(["open", "message {}", "close 3501 bad request"]);
  });

  it("holds what is sent before its id is known and sends it in order once it is", async () => {
    let give: (id: number) => void = () => undefined;
    const { socket } = open(new Promise<number>((resolve) => (give = resolve)));
    socket.send("a");
    socket.send("b");
    expect(vi.mocked(invoke).mock.calls.filter(([c]) => c === "realtime_send")).toHaveLength(0);
    give(3);
    await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.filter(([c]) => c === "realtime_send")).toHaveLength(2));
    const sent = vi
      .mocked(invoke)
      .mock.calls.filter(([c]) => c === "realtime_send")
      .map(([, a]) => a);
    expect(sent).toEqual([
      { id: 3, text: "a" },
      { id: 3, text: "b" },
    ]);
  });

  it("closes the Rust socket once its id is known, even when closed before that", async () => {
    let give: (id: number) => void = () => undefined;
    const { socket } = open(new Promise<number>((resolve) => (give = resolve)));
    socket.close();
    give(9);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("realtime_close", { id: 9 }));
  });

  it("reports a refused open as a close, so the caller reconnects", async () => {
    const { socket } = open(Promise.reject(new Error("not a Kick realtime server")));
    const closed = vi.fn();
    socket.addEventListener("close", closed);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledWith({ code: 1006, reason: "" }));
  });

  it("runs a once listener a single time", async () => {
    const { socket, emit } = open(Promise.resolve(1));
    const heard = vi.fn();
    socket.addEventListener("message", heard, { once: true });
    await Promise.resolve();
    emit({ kind: "message", data: "1" });
    emit({ kind: "message", data: "2" });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("stays quiet after its own close", async () => {
    const { socket, emit } = open(Promise.resolve(1));
    const heard = vi.fn();
    socket.addEventListener("message", heard);
    await Promise.resolve();
    socket.close();
    emit({ kind: "message", data: "late" });
    expect(heard).not.toHaveBeenCalled();
  });
});
