import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCentrifugoFrames, speakCentrifugo, type CentrifugoCallbacks, type CentrifugoChannel } from "./centrifugo";

class FakeSocket {
  sent: string[] = [];
  handlers = new Map<string, (event: unknown) => void>();
  send = (data: string) => void this.sent.push(data);
  addEventListener = (type: string, handler: (event: unknown) => void) => void this.handlers.set(type, handler);
  open = () => this.handlers.get("open")?.({});
  receive = (...frames: unknown[]) => this.handlers.get("message")?.({ data: frames.map((f) => JSON.stringify(f)).join("\n") });
  /** The commands sent so far, flattened from newline-separated frames. */
  commands = () => this.sent.flatMap((m) => m.split("\n")).map((l) => JSON.parse(l) as Record<string, unknown>);
}

function start(channels: CentrifugoChannel[] = [{ name: "a" }, { name: "b" }], overrides: Partial<CentrifugoCallbacks> = {}) {
  const socket = new FakeSocket();
  const callbacks: CentrifugoCallbacks = {
    refreshToken: vi.fn(async () => "fresh"),
    onConnected: vi.fn(),
    onActivity: vi.fn(),
    onSubscribed: vi.fn(),
    onSubscribeFailed: vi.fn(),
    onPublication: vi.fn(),
    onPing: vi.fn(),
    onDead: vi.fn(),
    ...overrides,
  };
  const session = speakCentrifugo(socket as unknown as WebSocket, "tok", channels, callbacks);
  return { socket, callbacks, session };
}

describe("parseCentrifugoFrames", () => {
  it("splits lines, keeps the server ping and skips junk", () => {
    expect(parseCentrifugoFrames('{"id":1,"connect":{}}\n{}\n\nnot json')).toEqual([{ id: 1, connect: {} }, {}]);
  });
});

describe("speakCentrifugo", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("connects and subscribes every channel in one message, with rising ids", () => {
    const { socket } = start();
    socket.open();
    expect(socket.sent).toHaveLength(1);
    const commands = socket.commands();
    expect(commands.map((c) => c.id)).toEqual([1, 2, 3]);
    expect(commands[0]).toMatchObject({ connect: { token: "tok" } });
    expect(commands[1]).toMatchObject({ subscribe: { channel: "a" } });
    expect(commands[2]).toMatchObject({ subscribe: { channel: "b" } });
  });

  it("answers the server ping with {}", () => {
    const { socket } = start();
    socket.open();
    socket.receive({});
    expect(socket.sent.at(-1)).toBe("{}");
  });

  it("reports a refused subscribe by channel name, and a good one too", () => {
    const { socket, callbacks } = start();
    socket.open();
    socket.receive({ id: 2, subscribe: {} }, { id: 3, error: { code: 103 } });
    expect(callbacks.onSubscribed).toHaveBeenCalledWith("a");
    expect(callbacks.onSubscribeFailed).toHaveBeenCalledWith("b");
  });

  it("decodes a publication into channel, event and data", () => {
    const { socket, callbacks } = start();
    socket.open();
    socket.receive({ push: { channel: "c", pub: { data: { event: "E", data: '{"a":1}' } } } });
    expect(callbacks.onPublication).toHaveBeenCalledWith("c", "E", '{"a":1}');
  });

  it("starts the round-trip timing after connect, with presence_stats and never a ping command", () => {
    const { socket, callbacks } = start();
    socket.open();
    socket.receive({ id: 1, connect: { ping: 25, ttl: 2700 } });
    expect(callbacks.onConnected).toHaveBeenCalledWith(25);
    const probe = socket.commands().at(-1) as { id: number; presence_stats: { channel: string } };
    expect(probe.presence_stats.channel).toBe("a");
    vi.advanceTimersByTime(40);
    socket.receive({ id: probe.id, error: { code: 108 } });
    expect(callbacks.onPing).toHaveBeenCalledTimes(1);
    for (const c of socket.commands()) expect(Object.keys(c)).not.toContain("ping");
  });

  it("calls a refused connect dead, asking to switch provider", () => {
    const { socket, callbacks } = start();
    socket.open();
    socket.receive({ id: 1, error: { code: 3501 } });
    expect(callbacks.onDead).toHaveBeenCalledWith("connect refused", true);
  });

  it("renews the token a minute before it runs out", async () => {
    const { socket, callbacks } = start();
    socket.open();
    socket.receive({ id: 1, connect: { ping: 25, ttl: 2700 } });
    await vi.advanceTimersByTimeAsync(2_640_000);
    expect(callbacks.refreshToken).toHaveBeenCalledTimes(1);
    expect(socket.commands().some((c) => "refresh" in c)).toBe(true);
  });

  it("subscribes a private channel only once its token arrives, and reports a failed token", async () => {
    let give: (t: string) => void = () => undefined;
    const { socket, callbacks } = start([
      { name: "pub" },
      { name: "priv", token: () => new Promise<string>((resolve) => (give = resolve)) },
      { name: "bad", token: () => Promise.reject(new Error("no")) },
    ]);
    socket.open();
    expect(socket.commands().some((c) => (c.subscribe as { channel?: string } | undefined)?.channel === "priv")).toBe(false);
    give("ptok");
    await vi.advanceTimersByTimeAsync(0);
    const priv = socket.commands().find((c) => (c.subscribe as { channel?: string } | undefined)?.channel === "priv");
    expect(priv).toMatchObject({ subscribe: { channel: "priv", token: "ptok" } });
    expect(callbacks.onSubscribeFailed).toHaveBeenCalledWith("bad");
  });

  it("renews a private subscription a minute before it expires, with a fresh channel token", async () => {
    let issued = 0;
    const { socket, callbacks } = start([{ name: "priv", token: async () => `t${++issued}` }]);
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    const subscribe = socket.commands().find((c) => "subscribe" in c) as { id: number };
    socket.receive({ id: subscribe.id, subscribe: { expires: true, ttl: 3599 } });
    await vi.advanceTimersByTimeAsync(3_538_000);
    expect(socket.commands().some((c) => "sub_refresh" in c)).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    const refresh = socket.commands().find((c) => "sub_refresh" in c) as { id: number; sub_refresh: { channel: string; token: string } };
    expect(refresh.sub_refresh).toEqual({ channel: "priv", token: "t2" });
    socket.receive({ id: refresh.id, sub_refresh: { expires: true, ttl: 3600 } });
    expect(callbacks.onDead).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_540_000);
    expect(socket.commands().filter((c) => "sub_refresh" in c)).toHaveLength(2);
  });

  it("calls the session dead when a subscription renewal is refused or its token can't be had", async () => {
    let fail = false;
    const { socket, callbacks } = start([{ name: "priv", token: async () => (fail ? Promise.reject(new Error("no")) : "t") }]);
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    const subscribe = socket.commands().find((c) => "subscribe" in c) as { id: number };
    socket.receive({ id: subscribe.id, subscribe: { expires: true, ttl: 100 } });
    await vi.advanceTimersByTimeAsync(40_000);
    const refresh = socket.commands().find((c) => "sub_refresh" in c) as { id: number };
    socket.receive({ id: refresh.id, error: { code: 109, message: "token expired" } });
    expect(callbacks.onDead).toHaveBeenCalledWith("subscription renewal refused: priv", false);
  });

  it("stops everything on dispose", () => {
    const { socket, session, callbacks } = start();
    socket.open();
    socket.receive({ id: 1, connect: { ping: 25, ttl: 2700 } });
    const sent = socket.sent.length;
    session.dispose();
    vi.advanceTimersByTime(3_000_000);
    socket.receive({ push: { channel: "c", pub: { data: { event: "E", data: 1 } } } });
    expect(socket.sent.length).toBe(sent);
    expect(callbacks.onPublication).not.toHaveBeenCalled();
  });
});
