import { describe, expect, it } from "vitest";
import { bufferAhead, LatencyReducer, ranDry, shouldChaseLatency, targetPlaybackRate, type ReducerSettings } from "./latencyReducer";

const SETTINGS: ReducerSettings = { minRate: 1.05, maxRate: 1.1, minThreshold: 1, maxThreshold: 2 };
const TICK_MS = 250;

/** Feeds a constant buffer level for `seconds`, returning the last output. */
function run(reducer: LatencyReducer, ahead: number, seconds: number, start = 1_000) {
  let out = reducer.tick({ ahead, playing: true, now: start }, SETTINGS);
  for (let t = TICK_MS; t <= seconds * 1000; t += TICK_MS) {
    out = reducer.tick({ ahead, playing: true, now: start + t }, SETTINGS);
  }
  return out;
}

describe("targetPlaybackRate", () => {
  it("plays at normal speed at or below the minimum threshold", () => {
    expect(targetPlaybackRate(undefined, SETTINGS)).toBe(1);
    expect(targetPlaybackRate(0.5, SETTINGS)).toBe(1);
    expect(targetPlaybackRate(1, SETTINGS)).toBe(1);
  });

  it("interpolates linearly between the thresholds", () => {
    expect(targetPlaybackRate(1.5, SETTINGS)).toBeCloseTo(1.075);
  });

  it("caps at the maximum rate", () => {
    expect(targetPlaybackRate(2, SETTINGS)).toBe(1.1);
    expect(targetPlaybackRate(9, SETTINGS)).toBe(1.1);
  });

  it("survives a misconfigured range where max threshold <= min threshold", () => {
    expect(targetPlaybackRate(1.5, { ...SETTINGS, maxThreshold: 1 })).toBe(1.1);
  });
});

describe("LatencyReducer", () => {
  it("stays at normal speed near the target", () => {
    expect(run(new LatencyReducer(), 0.8, 5)).toMatchObject({ rate: 1, skip: 0 });
  });

  it("ramps up to the catch-up rate instead of jumping", () => {
    const reducer = new LatencyReducer();
    const first = run(reducer, 3, 0.25);
    expect(first.rate).toBeGreaterThan(1);
    expect(first.rate).toBeLessThan(1.05);
    expect(run(reducer, 3, 2, 2_000).rate).toBeCloseTo(1.1);
  });

  it("keeps catching up until clearly below the threshold (hysteresis)", () => {
    const reducer = new LatencyReducer();
    run(reducer, 1.5, 5);
    expect(run(reducer, 0.9, 10, 10_000).rate).toBeCloseTo(1.05);
    expect(run(reducer, 0.6, 10, 30_000).rate).toBe(1);
  });

  it("slows down at once when the buffer nearly runs dry", () => {
    const reducer = new LatencyReducer();
    run(reducer, 1, 2);
    expect(reducer.tick({ ahead: 0.2, playing: true, now: 5_000 }, SETTINGS).rate).toBe(0.95);
  });

  it("raises the thresholds after stalls and relaxes them later", () => {
    const reducer = new LatencyReducer();
    reducer.onStall(1_000);
    reducer.onStall(1_000);
    expect(reducer.safetyMargin).toBe(1);
    // 1.8 s ahead is above the plain threshold but within the widened one.
    expect(run(reducer, 1.8, 5, 2_000).rate).toBe(1);
    run(reducer, 1.8, 130, 7_000);
    expect(reducer.safetyMargin).toBe(0);
  });

  it("flags a stream that stalls 3 times in 5 minutes, holds the raised margin, and can be reset", () => {
    const reducer = new LatencyReducer();
    reducer.onStall(1_000);
    reducer.onStall(60_000);
    expect(reducer.unstable).toBe(false);
    reducer.onStall(120_000);
    expect(reducer.unstable).toBe(true);
    expect(reducer.safetyMargin).toBe(3);
    // No decay while it stays unstable.
    run(reducer, 1.8, 70, 200_000);
    expect(reducer.safetyMargin).toBe(3);
    reducer.reset();
    expect(reducer.unstable).toBe(false);
    expect(reducer.safetyMargin).toBe(0);
  });

  it("stops being unstable once a whole window passes without a stall", () => {
    const reducer = new LatencyReducer();
    reducer.onStall(1_000);
    reducer.onStall(2_000);
    reducer.onStall(3_000);
    expect(reducer.unstable).toBe(true);
    reducer.tick({ ahead: 1, playing: true, now: 400_000 }, SETTINGS);
    expect(reducer.unstable).toBe(false);
  });

  it("skips ahead inside the buffer when far behind, then cools down", () => {
    const reducer = new LatencyReducer();
    const out = reducer.tick({ ahead: 9, playing: true, now: 1_000 }, SETTINGS);
    expect(out.skip).toBeCloseTo(9 - 1.5);
    expect(reducer.tick({ ahead: 9, playing: true, now: 2_000 }, SETTINGS).skip).toBe(0);
  });

  it("does nothing while paused or without a measurement", () => {
    const reducer = new LatencyReducer();
    expect(reducer.tick({ ahead: 5, playing: false, now: 1_000 }, SETTINGS)).toEqual({ latency: undefined, rate: 1, skip: 0 });
    expect(reducer.tick({ ahead: undefined, playing: true, now: 1_250 }, SETTINGS)).toEqual({ latency: undefined, rate: 1, skip: 0 });
  });
});

describe("shouldChaseLatency", () => {
  it("follows the Kick + setting rule on both Linux and Windows", () => {
    expect(shouldChaseLatency(true, true, "linux")).toBe(true);
    expect(shouldChaseLatency(false, true, "linux")).toBe(false);
    expect(shouldChaseLatency(true, false, "linux")).toBe(false);
    expect(shouldChaseLatency(true, true, "windows")).toBe(true);
    expect(shouldChaseLatency(false, true, "windows")).toBe(false);
    expect(shouldChaseLatency(true, false, "windows")).toBe(false);
  });
});

describe("ranDry", () => {
  it("is true only when nothing newer arrived, not before a hole", () => {
    expect(ranDry(46.06, 46.05)).toBe(true);
    expect(ranDry(undefined, 46.05)).toBe(true);
    // Recorded on Kick: stopped in a hole while the sound and later video were there.
    expect(ranDry(50.77, 48.79)).toBe(false);
  });
});

describe("bufferAhead", () => {
  it("clamps tiny post-stall playhead overshoots to 0 instead of negative", () => {
    const fakeVideo = (currentTime: number, end: number) =>
      ({
        currentTime,
        buffered: { length: 1, start: () => 0, end: () => end },
      }) as unknown as HTMLVideoElement;
    expect(bufferAhead(fakeVideo(33.38, 33.37))).toBe(0);
    expect(bufferAhead(fakeVideo(31.5, 33.37))).toBeCloseTo(1.87);
  });

  it("counts only what can play without a break", () => {
    const at = (currentTime: number, ...ranges: Array<[number, number]>) =>
      bufferAhead({
        currentTime,
        buffered: { length: ranges.length, start: (i: number) => ranges[i]![0], end: (i: number) => ranges[i]![1] },
      } as unknown as HTMLVideoElement);
    // Recorded on Kick: the picture was missing from 46.06 to 50.05, and this read 4.9 s.
    expect(at(45.5, [29.22, 46.06], [50.05, 50.4])).toBeCloseTo(0.56);
    expect(at(48.4, [29.22, 46.06], [50.05, 50.4])).toBeUndefined();
    expect(at(50.2, [29.22, 46.06], [50.05, 50.4])).toBeCloseTo(0.2);
    // A hole hls.js steps over doesn't end it.
    expect(at(45, [29, 46], [46.05, 48])).toBeCloseTo(3);
    expect(at(0, [29, 46])).toBeUndefined();
    expect(at(10)).toBeUndefined();
  });
});

/** Ticks a sawtooth `trough + seg - phase` for `ticks` ticks; returns every output. */
function sawtooth(r: LatencyReducer, trough: number, seg: number, ticks: number, start = 1_000, settings = SETTINGS) {
  const outs = [];
  for (let i = 0, now = start; i < ticks; i++, now += TICK_MS) {
    const ahead = trough + (seg - (((i * TICK_MS) / 1000) % seg));
    outs.push(r.tick({ ahead, playing: true, now, segmentDuration: seg }, settings));
  }
  return outs;
}

describe("LatencyReducer (seekOnly mode)", () => {
  it("never changes the rate in seekOnly mode", () => {
    const r = new LatencyReducer("seekOnly");
    const eager = { ...SETTINGS, minRate: 1.1, maxRate: 1.25, minThreshold: 0.5, maxThreshold: 1 };
    const outs = [...sawtooth(r, 3, 2.002, 40, 1_000, eager), ...sawtooth(r, 0.1, 2.002, 40, 11_000, eager)];
    r.onStall(21_000);
    outs.push(...sawtooth(r, 9, 2.002, 40, 21_250, eager));
    expect(new Set(outs.map((o) => o.rate))).toEqual(new Set([1]));
  });

  it("does not skip on healthy 2 s and 4.17 s whole-segment sawtooths", () => {
    expect(sawtooth(new LatencyReducer("seekOnly"), 1.0, 2.002, 200).every((o) => o.skip === 0)).toBe(true);
    expect(sawtooth(new LatencyReducer("seekOnly"), 1.1, 4.17, 200).every((o) => o.skip === 0)).toBe(true);
  });

  it("does not skip before a full segment cycle has been observed", () => {
    const r = new LatencyReducer("seekOnly");
    expect(r.tick({ ahead: 12, playing: true, now: 1_000, segmentDuration: 2 }, SETTINGS).skip).toBe(0);
  });

  it("skips once to segment headroom when the trough is far behind, then cools down for 60 s", () => {
    const r = new LatencyReducer("seekOnly");
    const first = sawtooth(r, 9, 2, 16).find((o) => o.skip > 0);
    // Trough 9 s, 2 s segments: lands at linuxLiveHeadroom(2) = 3 s ahead → skip ≈ ahead − 3.
    expect(first?.skip).toBeGreaterThan(5);
    const landedAhead = 9 + 2 - (first?.skip ?? 0); // upper bound of the sawtooth minus skip
    expect(landedAhead).toBeGreaterThanOrEqual(3);
    // Still far behind 30 s later: no second skip inside the cooldown.
    expect(sawtooth(r, 9, 2, 120, 31_000).every((o) => o.skip === 0)).toBe(true);
    // After 60 s it may skip again.
    expect(sawtooth(r, 9, 2, 40, 62_000).some((o) => o.skip > 0)).toBe(true);
  });

  it("lands further back after stalls", () => {
    const r = new LatencyReducer("seekOnly");
    r.onStall(500);
    r.onStall(600); // margin 1.0 s
    expect(r.safetyMargin).toBe(1);
    const outs = sawtooth(r, 9, 2, 16);
    const i = outs.findIndex((o) => o.skip > 0);
    const ahead = 9 + (2 - (((i * TICK_MS) / 1000) % 2));
    expect(ahead - outs[i]!.skip).toBeCloseTo(3 + 1, 1);
  });

  it("raises the margin on stall without resetting the smoothed latency", () => {
    const r = new LatencyReducer("seekOnly");
    sawtooth(r, 1, 2, 20);
    r.onStall(6_000);
    const out = r.tick({ ahead: 4.0, playing: true, now: 6_250, segmentDuration: 2 }, SETTINGS);
    expect(out.latency).toBeLessThan(3);
    expect(out.rate).toBe(1);
  });
});
