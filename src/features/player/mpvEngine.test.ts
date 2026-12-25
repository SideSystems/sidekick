import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { INITIAL_SNAPSHOT, MpvEngine, mpvSnapshot, pictureHole } from "./mpvEngine";
import type { NativeStatePayload } from "./nativePlayerHandle";
import type { EngineHandlers } from "./playbackEngine";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

type Listener = (event: { payload: unknown }) => void;
let listeners: Map<string, Listener>;

/** An event of the engine's own player. */
function emit(engine: MpvEngine, name: string, payload: object = {}): void {
  listeners.get(name)?.({ payload: { ...payload, player: engine.player } });
}

function state(over: Partial<NativeStatePayload> = {}): NativeStatePayload {
  return {
    player: 0,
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
    duration: null,
    seeking: false,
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
    onRefused: vi.fn(),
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
    emit(engine, "native-player://fatal", { message: "GL context could not be created" });
    emit(engine, "native-player://fatal", { message: "GL context could not be created" });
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

  it("reports an ad once per change", async () => {
    const h = handlers();
    const engine = new MpvEngine(h, { preference: "auto", lowLatency: false });
    await vi.waitFor(() => expect(listeners.size).toBe(6));
    emit(engine, "native-player://ad", { playing: true });
    emit(engine, "native-player://state", state());
    emit(engine, "native-player://ad", { playing: false });
    expect(h.onAd.mock.calls).toEqual([[true], [false]]);
  });

  it("without autoplay pauses as soon as the open is made", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true, autoplay: false });
    engine.load("https://example.invalid/master.m3u8");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("native_player_set", { player: engine.player, paused: true }));
    const calls = vi.mocked(invoke).mock.calls.map(([c]) => c);
    expect(calls.indexOf("native_player_set")).toBeGreaterThan(calls.indexOf("native_player_open"));
  });

  for (const lowLatency of [true, false]) {
    it(`seekBy(-10) at live targets position − 10 s and stays rewound (${lowLatency ? "low latency" : "normal"})`, async () => {
      const offsetMs = lowLatency ? 4_500 : 9_000;
      const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency });
      await vi.waitFor(() => expect(listeners.size).toBe(6));
      // Live: the frame on screen is the live offset behind the playlist's end.
      const position = Date.now() - offsetMs;
      emit(engine, "native-player://state", state({ wallMs: position, liveEdgeMs: position + offsetMs }));
      engine.sample();
      expect(engine.timeshifted).toBe(false);
      expect(Math.abs(engine.liveEdge - position)).toBeLessThan(100);

      engine.seekBy(-10);
      const seek = await vi.waitFor(() => {
        const sent = vi.mocked(invoke).mock.calls.find(([c]) => c === "native_player_seek_wall");
        if (!sent) throw new Error("no seek yet");
        return sent[1] as { player: number; wallMs: number };
      });
      expect(seek.player).toBe(engine.player);
      const target = seek.wallMs;
      expect(Math.abs(target - (position - 10_000))).toBeLessThan(100);

      emit(engine, "native-player://state", state({ wallMs: target, liveEdgeMs: position + offsetMs }));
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
        player: engine.player,
        url: "https://example.invalid/master.m3u8",
        lowLatency: false,
        preference: 720,
        audioOnlyHeight: null,
        recordingUrl: "https://example.invalid/rec.m3u8",
      }),
    );

    const seen: string[] = [];
    for (const name of ["playing", "pause", "waiting", "time"] as const) engine.on(name, () => seen.push(name));
    emit(engine, "native-player://state", state({ pausedForCache: true, timePos: null }));
    emit(engine, "native-player://state", state({ timePos: 1 }));
    emit(engine, "native-player://state", state({ timePos: 1.25 }));
    emit(engine, "native-player://state", state({ timePos: 1.25, paused: true }));
    expect(seen).toEqual(["waiting", "time", "playing", "time", "pause"]);
    expect(engine.paused).toBe(true);
    expect(engine.bufferAhead()).toBe(3);
    expect(engine.position).toBe(1_000_000);
    expect(engine.arrivedEnd).toBe(1_003);

    emit(engine, "native-player://qualities", { qualities: [{ level: 0, height: 1080, label: "1080p60" }] });
    expect(h.onQualities).toHaveBeenCalledWith([{ level: 0, height: 1080, label: "1080p60" }]);
    expect(h.onLevelPlaying).toHaveBeenCalledWith(0);
    emit(engine, "native-player://needs-new-source");
    expect(h.onNeedsNewSource).toHaveBeenCalledTimes(1);
  });

  it("ignores another player's events", async () => {
    const h = handlers();
    const engine = new MpvEngine(h, { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(listeners.size).toBe(6));
    listeners.get("native-player://state")?.({ payload: state({ player: engine.player + 1 }) });
    listeners.get("native-player://fatal")?.({ payload: { player: engine.player + 1, message: "gone" } });
    expect(engine.position).toBeNull();
    expect(h.onFatal).not.toHaveBeenCalled();
  });

  it("sets volume on mpv's 0–100 scale and the picture's fit, and unlistens on destroy", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(listeners.size).toBe(6));
    engine.setVolume(0.4, true);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("native_player_set", { player: engine.player, volume: 40, muted: true }));
    engine.setFit("zoom");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("native_player_set", { player: engine.player, fit: "zoom" }));
    engine.setRate(1.05);
    expect(engine.rate).toBe(1.05);
    engine.destroy();
    await vi.waitFor(() => expect(listeners.size).toBe(0));
    expect(invoke).toHaveBeenCalledWith("native_player_close", { player: engine.player });
  });

  it("says so when there is no room for another player, and asks for no other source", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "native_player_open") throw new Error("8 players are open already");
    });
    const h = handlers();
    new MpvEngine(h, { preference: "auto", lowLatency: true }).load("https://playback.live-video.net/master.m3u8");
    await vi.waitFor(() => expect(h.onRefused).toHaveBeenCalledTimes(1));
    expect(h.onNeedsNewSource).not.toHaveBeenCalled();
    expect(h.onFatal).not.toHaveBeenCalled();
  });
});

describe("MpvEngine changing hands", () => {
  it("says whether a frame is moving: who takes it over missed its events", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    await vi.waitFor(() => expect(listeners.has("native-player://state")).toBe(true));
    expect(engine.playing).toBe(false);
    emit(engine, "native-player://state", state());
    expect(engine.playing).toBe(true);
    emit(engine, "native-player://state", state({ pausedForCache: true }));
    expect(engine.playing).toBe(false);
  });
});

describe("MpvEngine being listened to", () => {
  it("hands out the sound it just played, until it is destroyed", async () => {
    vi.mocked(invoke).mockImplementation(async (command) =>
      command === "native_player_heard" ? new Uint8Array([1, 2]).buffer : undefined,
    );
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    await expect(engine.lastSeconds(12)).resolves.toEqual(new Uint8Array([1, 2]));
    expect(invoke).toHaveBeenCalledWith("native_player_heard", { seconds: 12, player: engine.player });
    engine.destroy();
    await expect(engine.lastSeconds(12)).rejects.toThrow("closed");
  });
});

describe("MpvEngine.staysPaused", () => {
  it("is not paused while it opens, unless it was asked to stay so", async () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    expect(engine.staysPaused).toBe(false);
    expect(new MpvEngine(handlers(), { preference: "auto", lowLatency: true, autoplay: false }).staysPaused).toBe(true);
    // Only the engine made last is told of states here.
    const listening = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    await new Promise((resolve) => setTimeout(resolve));
    emit(listening, "native-player://state", state({ paused: true }));
    expect(listening.staysPaused).toBe(true);
    emit(listening, "native-player://state", state());
    expect(listening.staysPaused).toBe(false);
  });
});

describe("pictureHole", () => {
  it("shows mpv's picture at its level, but none while it is hidden", () => {
    const engine = new MpvEngine(handlers(), { preference: "auto", lowLatency: true });
    expect(pictureHole(engine, { hidden: false, z: 1 })).toEqual({ player: engine.player, radius: 0, z: 1 });
    expect(pictureHole(engine, { hidden: true, z: 1 })).toBeNull();
    expect(pictureHole(null, { hidden: false, z: 0 })).toBeNull();
  });
});
