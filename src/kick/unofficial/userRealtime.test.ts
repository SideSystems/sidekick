import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call } from "@/lib/ipc";
import { KickSocket } from "@/lib/kickSocket";
import { connectUserRealtime, userBackoff, userIdFromToken, userRealtimeAction } from "./userRealtime";

vi.mock("@/lib/ipc", () => ({ call: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logInfo: vi.fn(), logToFile: vi.fn() }));
vi.mock("@/lib/kickSocket", () => ({ KickSocket: vi.fn() }));

const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

describe("userRealtimeAction", () => {
  it("maps the events that mean a refetch, with or without Kick's class prefix", () => {
    expect(userRealtimeAction("NotifyFollowersStreamHasStarted")).toBe("live-follows");
    expect(userRealtimeAction("PointsUpdated")).toBe("channel-points");
    expect(userRealtimeAction("App\\Events\\PointsUpdated")).toBe("channel-points");
    expect(userRealtimeAction("EarlyFollowerBadgeGranted")).toBeNull();
    expect(userRealtimeAction("App\\Events\\ChatMessageEvent")).toBeNull();
  });
});

describe("userIdFromToken", () => {
  it("reads a user id, and refuses a guest or a broken token", () => {
    expect(userIdFromToken(jwt("41234567"))).toBe(41234567);
    expect(userIdFromToken(jwt("guest:0f8b79d4-32c7-4e0a"))).toBeNull();
    expect(userIdFromToken("garbage")).toBeNull();
    expect(userIdFromToken("")).toBeNull();
  });
});

describe("userBackoff", () => {
  it("doubles from a second and stops at a minute", () => {
    expect([0, 1, 2, 5, 6, 7, 20].map(userBackoff)).toEqual([1_000, 2_000, 4_000, 32_000, 60_000, 60_000, 60_000]);
  });
});

class FakeSocket {
  static all: FakeSocket[] = [];
  handlers = new Map<string, (event: unknown) => void>();
  sent: string[] = [];
  closed = false;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  addEventListener = (type: string, handler: (event: unknown) => void) => void this.handlers.set(type, handler);
  send = (data: string) => void this.sent.push(data);
  close = () => void (this.closed = true);
  open = () => this.handlers.get("open")?.({});
  receive = (...frames: unknown[]) => this.handlers.get("message")?.({ data: frames.map((f) => JSON.stringify(f)).join("\n") });
}

/** What Kick answers, by route: signed in as user 7, Centrifugo offered. */
function kickAnswers(overrides: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = {
    "/api/v1/realtime/connection": { data: { connections: [{ provider: "centrifugo", credentials: { url: "wss://realtime.test/ws" } }] } },
    "/api/v1/realtime/auth/connection": { data: { token: jwt("7") } },
    "/api/v1/realtime/auth/channel": { data: { token: "channel-token" } },
    ...overrides,
  };
  vi.mocked(call).mockImplementation(async (_name, args) => {
    const path = (args as { request: { path: string } }).request.path;
    return answers[path];
  });
}

describe("connectUserRealtime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    // The socket is opened by the Rust side in the app; here a fake stands in for it.
    vi.mocked(KickSocket).mockImplementation(function (url: string) {
      return new FakeSocket(url);
    } as unknown as () => KickSocket);
    vi.mocked(call).mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("subscribes the user's own two channels and hands on what Kick pushes", async () => {
    kickAnswers();
    const onEvent = vi.fn();
    const source = connectUserRealtime({ onEvent });
    await vi.advanceTimersByTimeAsync(0);
    const socket = FakeSocket.all[0]!;
    expect(socket.url).toBe("wss://realtime.test/ws");
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    const names = socket.sent
      .flatMap((m) => m.split("\n"))
      .map((l) => (JSON.parse(l) as { subscribe?: { channel: string } }).subscribe?.channel);
    expect(names).toContain("private-userfeed.7");
    expect(names).toContain("private-channelpoints-7");
    socket.receive({ push: { channel: "private-userfeed.7", pub: { data: { event: "NotifyFollowersStreamHasStarted", data: "{}" } } } });
    expect(onEvent).toHaveBeenCalledWith("private-userfeed.7", "NotifyFollowersStreamHasStarted", "{}");
    source.dispose();
    expect(socket.closed).toBe(true);
  });

  it("opens no socket when the connection token is a guest's (not signed in)", async () => {
    kickAnswers({ "/api/v1/realtime/auth/connection": { data: { token: jwt("guest:abc") } } });
    connectUserRealtime({ onEvent: vi.fn() });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("opens no socket when Kick offers only Pusher", async () => {
    kickAnswers({
      "/api/v1/realtime/connection": { data: { connections: [{ provider: "pusher", credentials: { app_key: "k", cluster: "us2" } }] } },
    });
    connectUserRealtime({ onEvent: vi.fn() });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("gives up after three refused subscriptions in a row, waiting at least 30 s between tries", async () => {
    kickAnswers();
    connectUserRealtime({ onEvent: vi.fn() });
    for (let tries = 1; tries <= 3; tries += 1) {
      await vi.advanceTimersByTimeAsync(70_000);
      const socket = FakeSocket.all[tries - 1]!;
      expect(socket).toBeDefined();
      socket.open();
      await vi.advanceTimersByTimeAsync(0);
      const subscribe = socket.sent
        .flatMap((m) => m.split("\n"))
        .map((l) => JSON.parse(l) as { id: number; subscribe?: unknown })
        .find((c) => c.subscribe);
      socket.receive({ id: subscribe!.id, error: { code: 103, message: "permission denied" } });
    }
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSocket.all).toHaveLength(3);
  });
});
