import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_PRESETS,
  NO_CHANGE,
  SharedAudioLifecycle,
  audioTap,
  audioValues,
  compressorFor,
  elementGain,
  isMediaMuted,
  nativeAudioShape,
  setMediaSound,
} from "./audioEnhancer";

vi.mock("@/lib/platform", async (importOriginal) => ({ ...(await importOriginal<object>()), platform: "linux" }));

describe("audioValues", () => {
  it("takes a preset's own values and ignores the sliders", () => {
    expect(audioValues("bass", { bass: -9, treble: 0, compression: 0 })).toEqual(AUDIO_PRESETS.find((p) => p.id === "bass")?.values);
  });

  it("keeps the custom sliders inside their range", () => {
    expect(audioValues("custom", { bass: 40, treble: -40, compression: 3 })).toEqual({ bass: 12, treble: -12, compression: 1 });
  });
});

describe("compressorFor", () => {
  it("changes nothing at zero", () => {
    const none = compressorFor(NO_CHANGE);
    expect(none).toMatchObject({ threshold: 0, ratio: 1 });
    expect(none.makeupDb).toBeCloseTo(0);
  });

  it("squeezes harder as the amount grows, and gives back part of the loudness", () => {
    const soft = compressorFor({ bass: 0, treble: 0, compression: 0.3 });
    const hard = compressorFor({ bass: 0, treble: 0, compression: 0.9 });
    expect(hard.ratio).toBeGreaterThan(soft.ratio);
    expect(hard.threshold).toBeLessThan(soft.threshold);
    expect(hard.makeupDb).toBeGreaterThan(soft.makeupDb);
  });

  it("leaves headroom for a boost", () => {
    const flat = compressorFor({ bass: 0, treble: 0, compression: 0.5 });
    const boosted = compressorFor({ bass: 10, treble: 0, compression: 0.5 });
    expect(boosted.makeupDb).toBeCloseTo(flat.makeupDb - 3.5);
  });
});

describe("SharedAudioLifecycle", () => {
  function fakeContext(initial: AudioContextState = "running") {
    const ctx = {
      state: initial,
      resume: vi.fn(async () => {
        ctx.state = "running";
      }),
      suspend: vi.fn(async () => {
        ctx.state = "suspended";
      }),
    };
    return ctx;
  }

  it("suspends only after all active videos go idle and the grace period elapses", () => {
    vi.useFakeTimers();
    try {
      const lifecycle = new SharedAudioLifecycle(2_000);
      const ctx = fakeContext("running");
      const v1 = {};
      const v2 = {};
      lifecycle.markActive(v1, ctx);
      lifecycle.markActive(v2, ctx);
      lifecycle.markIdle(v1, ctx);
      vi.advanceTimersByTime(5_000);
      expect(ctx.suspend).not.toHaveBeenCalled();

      lifecycle.markIdle(v2, ctx);
      vi.advanceTimersByTime(1_999);
      expect(ctx.suspend).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(ctx.suspend).toHaveBeenCalledTimes(1);
      expect(ctx.state).toBe("suspended");
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels a pending suspend on quick channel switch and resumes when suspended", () => {
    vi.useFakeTimers();
    try {
      const lifecycle = new SharedAudioLifecycle(2_000);
      const ctx = fakeContext("suspended");
      const v1 = {};
      const v2 = {};
      lifecycle.markActive(v1, ctx);
      expect(ctx.resume).toHaveBeenCalledTimes(1);
      lifecycle.markIdle(v1, ctx);
      vi.advanceTimersByTime(1_000);
      lifecycle.markActive(v2, ctx);
      vi.advanceTimersByTime(5_000);
      expect(ctx.suspend).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("nativeAudioShape", () => {
  it("sends the same compressor as the Web Audio path", () => {
    const values = AUDIO_PRESETS.find((p) => p.id === "voice")!.values;
    const shape = nativeAudioShape(values);
    const compressor = compressorFor(values);
    expect(shape).toEqual({ bass: values.bass, treble: values.treble, ...compressor });
  });

  it("is flat for no change", () => {
    expect(nativeAudioShape(NO_CHANGE)).toMatchObject({ bass: 0, treble: 0, threshold: 0, ratio: 1 });
  });
});

it("applies the element's volume itself only where WebKitGTK ignores it", () => {
  expect(elementGain("linux", 0.36, false)).toBe(0.36);
  expect(elementGain("linux", 0.36, true)).toBe(0);
  expect(elementGain("windows", 0.36, false)).toBe(1);
  expect(elementGain("windows", 0.36, true)).toBe(1);
});

describe("the sound path's volume", () => {
  const gains: Array<{ gain: { value: number } }> = [];
  /** The last chain's volume node: the last one it makes. */
  const heard = () => gains[gains.length - 1]!.gain.value;

  beforeEach(() => {
    vi.useFakeTimers();
    const node = () => ({
      connect: (next: unknown) => next,
      disconnect: () => undefined,
      frequency: { value: 0 },
      knee: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      gain: { value: 1, setTargetAtTime: () => undefined },
      threshold: { setTargetAtTime: () => undefined },
      ratio: { setTargetAtTime: () => undefined },
    });
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "running";
        currentTime = 0;
        destination = {};
        createMediaElementSource = node;
        createBiquadFilter = node;
        createDynamicsCompressor = node;
        resume = async () => undefined;
        suspend = async () => undefined;
        createGain() {
          const made = node();
          gains.push(made);
          return made;
        }
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function fakeVideo() {
    const listeners = new Set<() => void>();
    const fields = {
      volume: 0.5,
      muted: false,
      paused: true,
      isConnected: false,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
    /** Sets the element past the app, and says so. */
    const change = (values: { volume?: number; muted?: boolean }) => {
      Object.assign(fields, values);
      listeners.forEach((listener) => listener());
    };
    return { video: fields as unknown as HTMLVideoElement, listeners, change };
  }

  it("follows the element for as long as the path is plugged in", () => {
    const { video, listeners, change } = fakeVideo();
    const tap = audioTap(video)!;
    // A tap listens before the volume, so a muted player is still heard by song recognition.
    expect(tap.output).not.toBe(gains[gains.length - 1]);
    expect(heard()).toBe(0.5);
    change({ volume: 0.2 });
    expect(heard()).toBe(0.2);
    change({ muted: true });
    expect(heard()).toBe(0);

    tap.release();
    vi.advanceTimersByTime(3_000);
    expect(listeners.size).toBe(0);

    // Changed while unplugged: plugging back in picks it up.
    Object.assign(video, { volume: 0.8, muted: false });
    audioTap(video);
    audioTap(video);
    expect(heard()).toBe(0.8);
    expect(listeners.size).toBe(1);
  });

  /** A wired video in WebKitGTK: what is set holds for a moment, then goes back to what was set before it. */
  function bouncingVideo() {
    const { video, change } = fakeVideo();
    for (const key of ["volume", "muted"] as const) {
      let value: number | boolean = video[key];
      let before = value;
      Object.defineProperty(video, key, {
        get: () => value,
        set: (next: number | boolean) => {
          value = next;
          change({});
          value = before;
          before = next;
          change({});
        },
      });
    }
    return video;
  }

  it("is what the app asked for, also when the element goes back to what it had", () => {
    const video = bouncingVideo();
    audioTap(video);
    const set = (volume: number, muted: boolean) => {
      setMediaSound(video, { volume, muted });
      expect(heard()).toBe(muted ? 0 : volume);
    };
    for (const volume of [0.1, 0.5, 0.02, 1]) set(volume, false);
    for (const muted of [true, false, true, false, false, true]) set(1, muted);
    set(0.3, true);
    for (const muted of [false, true, false]) set(0.3, muted);
  });

  it("changes only what it is told", () => {
    const video = bouncingVideo();
    audioTap(video);
    setMediaSound(video, { volume: 0.4, muted: false });
    setMediaSound(video, { muted: true });
    expect(heard()).toBe(0);
    expect(isMediaMuted(video)).toBe(true);
    setMediaSound(video, { volume: 0.6 });
    expect(heard()).toBe(0);
    setMediaSound(video, { muted: false });
    expect(heard()).toBe(0.6);
    expect(isMediaMuted(video)).toBe(false);
  });

  it("holds what is wanted at once when the path is made or plugged in again", () => {
    const video = bouncingVideo();
    setMediaSound(video, { volume: 0.3, muted: false });
    const tap = audioTap(video)!;
    expect(heard()).toBe(0.3);

    tap.release();
    vi.advanceTimersByTime(3_000);
    setMediaSound(video, { volume: 0.7, muted: true });
    setMediaSound(video, { muted: false });
    audioTap(video);
    expect(heard()).toBe(0.7);
  });

  it("sets the element too, which is all other platforms have", () => {
    const { video } = fakeVideo();
    setMediaSound(video, { volume: 0.2, muted: true });
    expect([video.volume, video.muted]).toEqual([0.2, true]);
  });
});
