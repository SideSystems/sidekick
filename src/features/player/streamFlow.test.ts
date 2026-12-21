import { describe, expect, it } from "vitest";
import { LatencyReducer } from "./latencyReducer";
import { arrivalBars, flowVerdict, reducerSettings, StreamFlow } from "./streamFlow";

const SETTINGS = {
  latencyAuto: true,
  latencyReserve: 0.5,
  reducerMinRate: 1.05,
  reducerMaxRate: 1.1,
  reducerMinThreshold: 1,
  reducerMaxThreshold: 2,
};
const TICK_MS = 250;

/** Media time that has arrived by `s` seconds: in step with the clock, or held back `gap` s in every 20 and then caught up. */
const steady = (s: number) => s;
const faltering = (gap: number) => (s: number) => (s % 20 < gap ? s - (s % 20) : s);

/** Plays an arrival curve for `seconds`; counts stalls after the first 30 s. */
function play(channel: string, arrival: (s: number) => number, seconds: number, settings = SETTINGS) {
  const flow = new StreamFlow(channel);
  const reducer = new LatencyReducer();
  let position = arrival(1) - 2;
  let stalled = false;
  let stalls = 0;
  let behind = 0;
  let ticks = 0;
  for (let s = 1; s < seconds; s += TICK_MS / 1000) {
    const now = s * 1000;
    const end = arrival(s);
    flow.measure(now, end);
    const limits = reducerSettings(settings, flow);
    const out = reducer.tick({ ahead: end - position, playing: true, now }, limits);
    flow.record({ at: now, ahead: end - position });
    position += out.skip;
    const next = position + (out.rate * TICK_MS) / 1000;
    const dry = next >= end + TICK_MS / 1000;
    if (dry && !stalled) {
      reducer.onStall(now);
      if (s > 30) stalls += 1;
    }
    stalled = dry;
    position = dry ? position : next;
    if (s > 30) {
      behind += s - position;
      ticks += 1;
    }
  }
  return { flow, stalls, behind: behind / ticks };
}

describe("StreamFlow", () => {
  it("asks for almost nothing on a steady stream and for the gap on a faltering one", () => {
    expect(play("steady", steady, 120).flow.need).toBeLessThan(0.1);
    const need = play("weak", faltering(2.5), 120).flow.need;
    expect(need).toBeGreaterThan(1.8);
    expect(need).toBeLessThan(2.6);
  });

  it("plays a steady stream closer to live, and a faltering one with fewer stalls, than the fixed thresholds", () => {
    const fixed = { ...SETTINGS, latencyAuto: false };
    expect(play("steady", steady, 180).behind).toBeLessThan(play("steady", steady, 180, fixed).behind);
    const weak = play("weak2", faltering(2.5), 300);
    expect(weak.stalls).toBeLessThan(play("weak2", faltering(2.5), 300, fixed).stalls);
  });

  it("forgets an outage after two minutes and never asks for more than 4 s", () => {
    const outage = (s: number) => (s > 30 && s < 50 ? 30 : s);
    expect(play("outage", outage, 60).flow.need).toBe(4);
    expect(play("outage", outage, 180).flow.need).toBeLessThan(0.1);
  });

  it("doesn't count the burst that loads at the start", () => {
    expect(play("start", (s) => Math.min(s, s * 3 - 8), 30).flow.need).toBeLessThan(0.2);
  });

  it("starts with what the channel needed last time, until it is measured again or forgotten", () => {
    play("known", faltering(2.5), 60);
    const again = new StreamFlow("known");
    expect(again.need).toBeGreaterThan(1.5);
    again.forget();
    expect(again.need).toBe(0.75);
  });

  it("starts over when paused", () => {
    const { flow } = play("paused", steady, 60);
    flow.measure(61_000, undefined);
    expect(flow.warm).toBe(false);
  });

  it("uses the user's own thresholds when the automatic target is off", () => {
    const limits = reducerSettings({ ...SETTINGS, latencyAuto: false }, new StreamFlow("manual"));
    expect(limits).toEqual({ minRate: 1.05, maxRate: 1.1, minThreshold: 1, maxThreshold: 2 });
  });
});

describe("on Linux", () => {
  it("steers by the same fixed thresholds as before, whatever the setting says", () => {
    const limits = reducerSettings(SETTINGS, new StreamFlow("linux"), "linux");
    expect(limits).toEqual({ minRate: 1.05, maxRate: 1.1, minThreshold: 1, maxThreshold: 2 });
  });

  it("calls the stream uneven only once playback keeps stalling", () => {
    const { flow } = play("linux weak", faltering(2.5), 60);
    expect(flowVerdict(flow, false, "linux")).toBe("steady");
    expect(flowVerdict(flow, true, "linux")).toBe("uneven");
  });
});

describe("the graph's data", () => {
  it("tells steady, uneven and slower than real time apart", () => {
    expect(flowVerdict(new StreamFlow("new"))).toBe("measuring");
    expect(flowVerdict(play("a", steady, 90).flow)).toBe("steady");
    expect(flowVerdict(play("b", faltering(2.5), 95).flow)).toBe("uneven");
    expect(flowVerdict(play("c", (s) => s * 0.8, 90).flow)).toBe("slow");
  });

  it("shows arrival at 1x for a steady stream and keeps one minute", () => {
    const { flow } = play("d", steady, 120);
    const bars = arrivalBars(flow.history);
    expect(bars.length).toBeGreaterThanOrEqual(29);
    expect(bars.length).toBeLessThanOrEqual(31);
    for (const bar of bars.slice(1)) expect(bar.speed).toBeCloseTo(1);
  });
});
