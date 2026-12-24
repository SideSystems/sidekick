import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

type Listener = (event: { payload: unknown }) => void;
let listeners: Map<string, Set<Listener>>;

function emit(name: string, payload: unknown): void {
  for (const cb of [...(listeners.get(name) ?? [])]) cb({ payload });
}

const listenerCount = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
const commands = () => vi.mocked(invoke).mock.calls.map(([command]) => command);

/** The module as a freshly loaded page has it. */
async function loadPage() {
  vi.resetModules();
  return (await loadModule()).NativePlayerHandle;
}

/** The module as `loadPage` loaded it. */
const loadModule = () => import("./nativePlayerHandle");

beforeEach(() => {
  listeners = new Map();
  vi.mocked(listen).mockReset();
  vi.mocked(listen).mockImplementation(async (name, cb) => {
    const set = listeners.get(name) ?? new Set();
    listeners.set(name, set.add(cb as Listener));
    return () => set.delete(cb as Listener);
  });
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockResolvedValue(undefined);
});

describe("NativePlayerHandle", () => {
  it("gives every player its own ID and only its own events", async () => {
    const Handle = await loadPage();
    const a = new Handle();
    const b = new Handle();
    expect(a.id).toBeGreaterThan(0);
    expect(b.id).not.toBe(a.id);
    const seen: unknown[] = [];
    a.on("fatal", (payload) => seen.push(payload));
    await a.ready;
    emit("native-player://fatal", { player: b.id, message: "b" });
    emit("native-player://fatal", { player: a.id, message: "a" });
    expect(seen).toEqual([{ player: a.id, message: "a" }]);
  });

  it("hears only what is sent to its own window: every window numbers its players from 1", async () => {
    const Handle = await loadPage();
    const handle = new Handle();
    handle.on("ended", () => undefined);
    await handle.ready;
    // Without a target it would hear every window's events (Tauri's "Any").
    expect(vi.mocked(listen).mock.calls.map((call) => call[2])).toEqual([{ target: "main" }]);
  });

  it("sends its commands with its ID", async () => {
    const Handle = await loadPage();
    const handle = new Handle();
    await handle.send("set", { paused: true });
    expect(invoke).toHaveBeenLastCalledWith("native_player_set", { player: handle.id, paused: true });
    await handle.send("go_live");
    expect(invoke).toHaveBeenLastCalledWith("native_player_go_live", { player: handle.id });
  });

  it("rejects when the backend refuses a command", async () => {
    const Handle = await loadPage();
    const handle = new Handle();
    await handle.ready;
    vi.mocked(invoke).mockRejectedValueOnce("invalid stream URL");
    await expect(handle.send("open", {})).rejects.toBeDefined();
  });

  it("closes the previous page's players once, before anything else", async () => {
    let closed = () => {};
    vi.mocked(invoke).mockImplementation((command) =>
      command === "native_player_close_all" ? new Promise<void>((resolve) => (closed = resolve)) : Promise.resolve(undefined),
    );
    const Handle = await loadPage();
    const a = new Handle();
    const b = new Handle();
    const seen = vi.fn();
    b.on("ended", seen);
    // The video hole's rect, which the backend would forget with the old players.
    const { sendToPlayer } = await loadModule();
    const sent = [sendToPlayer(a.id, "set_rect", {}), b.send("set", { muted: true }), a.send("set", { muted: false }), a.send("go_live")];
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(commands()).toEqual(["native_player_close_all"]);
    // The previous page's player may have had the same ID: its events don't count.
    emit("native-player://ended", { player: b.id });
    expect(seen).not.toHaveBeenCalled();
    closed();
    await Promise.all(sent);
    expect(vi.mocked(invoke).mock.calls.slice(1)).toEqual([
      ["native_player_set_rect", { player: a.id }],
      ["native_player_set", { player: b.id, muted: true }],
      ["native_player_set", { player: a.id, muted: false }],
      ["native_player_go_live", { player: a.id }],
    ]);
  });

  it("works on when the previous page's players could not be closed", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("no main loop");
    const Handle = await loadPage();
    const handle = new Handle();
    await handle.ready;
    await handle.send("go_live");
    expect(commands().filter((command) => command !== "log_frontend")).toEqual(["native_player_close_all", "native_player_go_live"]);
    expect(invoke).toHaveBeenCalledWith("log_frontend", { level: "warn", message: expect.stringContaining("no main loop") });
  });

  it("destroy lets go of the listeners and closes its player once", async () => {
    const Handle = await loadPage();
    const handle = new Handle();
    const seen = vi.fn();
    handle.on("state", seen);
    handle.on("ended", seen);
    await handle.ready;
    expect(listenerCount()).toBe(2);
    const late = [...(listeners.get("native-player://ended") ?? [])];
    handle.destroy();
    handle.destroy();
    late.forEach((cb) => cb({ payload: { player: handle.id } }));
    expect(seen).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(commands().filter((c) => c === "native_player_close")).toHaveLength(1));
    expect(invoke).toHaveBeenLastCalledWith("native_player_close", { player: handle.id });
    expect(listenerCount()).toBe(0);
    await expect(handle.send("go_live")).rejects.toThrow();
  });

  it("the function `on` returns removes only that listener", async () => {
    const Handle = await loadPage();
    const handle = new Handle();
    const off = handle.on("ended", vi.fn());
    handle.on("fatal", vi.fn());
    await handle.ready;
    off();
    await vi.waitFor(() => expect(listenerCount()).toBe(1));
    expect(listeners.get("native-player://fatal")?.size).toBe(1);
  });

  it("is not ready when an event can't be subscribed to, and lets go of the others", async () => {
    vi.mocked(listen).mockImplementation(async (name, cb) => {
      if (name === "native-player://ended") throw new Error("no event plugin");
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set.add(cb as Listener));
      return () => set.delete(cb as Listener);
    });
    const Handle = await loadPage();
    const handle = new Handle();
    handle.on("state", vi.fn());
    handle.on("ended", vi.fn());
    handle.on("fatal", vi.fn());
    await expect(handle.ready).rejects.toThrow("no event plugin");
    await vi.waitFor(() => expect(listenerCount()).toBe(0));
  });
});
