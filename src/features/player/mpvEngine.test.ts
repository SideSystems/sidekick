import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { INITIAL_SNAPSHOT, MpvEngine, mpvSnapshot, type NativeStatePayload } from "./mpvEngine";
import type { EngineHandlers } from "./playbackEngine";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

type Listener = (event: { payload: unknown }) => void;
let listeners: Map<string, Listener>;

function emit(name: string, payload: unknown): void {
  listeners.get(name)?.({ payload });
}

function state(over: Partial<NativeStatePayload> = {}): NativeStatePayload {
  return {
    paused: false,
    pausedForCache: false,
    timePos: 1,
    demuxerCacheDuration: 3,
    speed: 1,
    volume: 80,
    mute: false,
    width: 1920,
    height: 1080,
    estimatedVfFps: 60,
    frameDropCount: 0,
    idleActive: false,
    eofReached: false,
    wallMs: 1_000_000,
    liveEdgeMs: 1_005_000,
    variant: 0,
    bufferAheadS: 3,
    ...over,
  };
}

function handlers() {
  return {
    onQualities: vi.fn(),
    onLevelPlaying: vi.fn(),
    onNeedsNewSource: vi.fn(),
    onAd: vi.fn(),
    onFatal: vi.fn(),
  } satisfies EngineHandlers;
}

beforeEach(() => {
  listeners = new Map();
  vi.mocked(listen).mockReset();
  vi.mocked(listen).mockImplementation(async (name, cb) => {
    listeners.set(name, cb as Listener);
    return () => listeners.delete(name);
  });
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockResolvedValue(undefined);
});

describe("mpvSnapshot", () => {
  it("maps native state to paused, buffer and wall clock", () => {
    const next = mpvSnapshot(INITIAL_SNAPSHOT, state({ pausedForCache: true, bufferAheadS: 2.5, wallMs: 42_000, liveEdgeMs: 50_000 }));
    expect(next).toMatchObject({ paused: false, buffering: true, bufferAhead: 2.5, wallMs: 42_000, liveEdgeMs: 50_000, timePos: 1 });

    // Fields mpv doesn't know right now (null) keep what was known, except the playhead's own clock.
    const later = mpvSnapshot(next, state({ paused: null as unknown as boolean, liveEdgeMs: null, wallMs: null, bufferAheadS: null }));
    expect(later).toMatchObject({ paused: false, liveEdgeMs: 50_000, wallMs: null, bufferAhead: null });
  });
});

describe("MpvEngine", () => {
  it("falls back to hls when native init fails", async () => {
    const h = handlers();
    const engine = new MpvEngine(h, { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(listeners.has("native-player://fatal")).toBe(true));
    engine.load("https://example.invalid/master.m3u8");
    await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.some(([c]) => c === "native_player_open")).toBe(true));
    emit("native-player://fatal", { message: "GL context could not be created" });
    emit("native-player://fatal", { message: "GL context could not be created" });
    expect(h.onFatal).toHaveBeenCalledTimes(1);
  });

  it("takes a rejected open as a failed source, not a broken native player", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "native_player_open") throw new Error("invalid stream URL");
      return undefined;
    });
    const h = handlers();
    new MpvEngine(h, { preference: "auto", lowLatency: true }).load("https://example.invalid/master.m3u8");
    await vi.waitFor(() => expect(h.onNeedsNewSource).toHaveBeenCalledTimes(1));
    expect(h.onFatal).not.toHaveBeenCalled();
  });

  it("lets go of the listeners that subscribed when another one fails, and is fatal", async () => {
    vi.mocked(listen).mockImplementation(async (name, cb) => {
      if (name === "native-player://ended") throw new Error("no event plugin");
      listeners.set(name, cb as Listener);
      return () => listeners.delete(name);
    });
    const h = handlers();
    new MpvEngine(h, { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(h.onFatal).toHaveBeenCalledTimes(1));
    expect(listeners.size).toBe(0);
  });

  it("without autoplay pauses as soon as the open is made", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true, autoplay: false });
    engine.load("https://example.invalid/master.m3u8");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("native_player_set", { paused: true }));
    const calls = vi.mocked(invoke).mock.calls.map(([c, a]) => `${c}${c === "native_player_set" ? JSON.stringify(a) : ""}`);
    expect(calls.indexOf('native_player_set{"paused":true}')).toBeGreaterThan(calls.indexOf("native_player_open"));
  });

  for (const lowLatency of [true, false]) {
    it(`seekBy(-10) at live targets position − 10 s and stays rewound (${lowLatency ? "low latency" : "normal"})`, async () => {
      const offsetMs = lowLatency ? 4_500 : 9_000;
      const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency });
      await vi.waitFor(() => expect(listeners.size).toBe(5));
      // Live: the frame on screen is the live offset behind the playlist's end.
      const position = Date.now() - offsetMs;
      emit("native-player://state", state({ wallMs: position, liveEdgeMs: position + offsetMs }));
      engine.sample();
      expect(engine.timeshifted).toBe(false);
      expect(Math.abs(engine.liveEdge - position)).toBeLessThan(100);

      engine.seekBy(-10);
      const seek = vi.mocked(invoke).mock.calls.find(([c]) => c === "native_player_seek_wall");
      const target = (seek?.[1] as { wallMs: number }).wallMs;
      expect(Math.abs(target - (position - 10_000))).toBeLessThan(100);

      emit("native-player://state", state({ wallMs: target, liveEdgeMs: position + offsetMs }));
      engine.sample();
      engine.sample();
      expect(engine.timeshifted).toBe(true);
      expect(engine.behind).toBeGreaterThan(9.5);
      expect(engine.behind).toBeLessThan(10.5);
    });
  }

  it("opens with the current state and reports playback events", async () => {
    const h = handlers();
    const engine = new MpvEngine(h, { preference: 720, lowLatency: false });
    engine.setAudioOnly(false, 160);
    engine.setRecording("https://example.invalid/rec.m3u8");
    await vi.waitFor(() => expect(listeners.has("native-player://state")).toBe(true));
    engine.load("https://example.invalid/master.m3u8");
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("native_player_open", {
        url: "https://example.invalid/master.m3u8",
        lowLatency: false,
        preference: 720,
        audioOnlyHeight: null,
        recordingUrl: "https://example.invalid/rec.m3u8",
      }),
    );

    const seen: string[] = [];
    for (const name of ["playing", "pause", "waiting", "time"] as const) engine.on(name, () => seen.push(name));
    emit("native-player://state", state({ pausedForCache: true, timePos: null }));
    emit("native-player://state", state({ timePos: 1 }));
    emit("native-player://state", state({ timePos: 1.25 }));
    emit("native-player://state", state({ timePos: 1.25, paused: true }));
    expect(seen).toEqual(["waiting", "time", "playing", "time", "pause"]);
    expect(engine.paused).toBe(true);
    expect(engine.bufferAhead()).toBe(3);
    expect(engine.position).toBe(1_000_000);
    expect(engine.arrivedEnd).toBe(1_003);

    emit("native-player://qualities", [{ level: 0, height: 1080, label: "1080p60" }]);
    expect(h.onQualities).toHaveBeenCalledWith([{ level: 0, height: 1080, label: "1080p60" }]);
    expect(h.onLevelPlaying).toHaveBeenCalledWith(0);
    emit("native-player://needs-new-source", null);
    expect(h.onNeedsNewSource).toHaveBeenCalledTimes(1);
  });

  it("sets volume on mpv's 0–100 scale and unlistens on destroy", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(listeners.size).toBe(5));
    engine.setVolume(0.4, true);
    expect(invoke).toHaveBeenCalledWith("native_player_set", { volume: 40, muted: true });
    engine.setRate(1.05);
    expect(engine.rate).toBe(1.05);
    engine.destroy();
    await vi.waitFor(() => expect(listeners.size).toBe(0));
    expect(invoke).toHaveBeenCalledWith("native_player_close", undefined);
  });
});
