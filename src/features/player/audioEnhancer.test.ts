import { describe, expect, it, vi } from "vitest";
import { AUDIO_PRESETS, NO_CHANGE, SharedAudioLifecycle, audioValues, compressorFor, nativeAudioShape } from "./audioEnhancer";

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
