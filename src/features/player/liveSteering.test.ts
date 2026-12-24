import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettings } from "@/features/settings/settings";
import { steerLive, type SteeredTick, type SteeringOptions } from "./liveSteering";
import type { PlaybackEngine, PlaybackEvent } from "./playbackEngine";

vi.mock("@/lib/platform", async (original) => ({ ...(await original<object>()), platform: "windows" }));

class FakeEngine {
  kind = "hls" as const;
  paused = false;
  timeshifted = false;
  rate = 1;
  ahead = 1;
  behind = 0;
  position = 0;
  arrivedEnd = 0;
  latency = 3;
  segmentDuration = 2;
  sampled = false;
  sample = () => this.sampled;
  returnToLive = vi.fn();
  private listeners = new Map<string, Set<() => void>>();
  bufferAhead = () => this.ahead;
  setRate = (rate: number) => void (this.rate = rate);
  on(event: PlaybackEvent, cb: () => void) {
    const set = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, set.add(cb));
    return () => void set.delete(cb);
  }
  emit(event: PlaybackEvent) {
    for (const cb of this.listeners.get(event) ?? []) cb();
  }
}

let engine: FakeEngine;
let video: { currentTime: number; seeking: boolean; readyState: number };
let ticks: SteeredTick[];
let stop: () => void;

const steer = (options: Partial<SteeringOptions> = {}) => {
  const steering = steerLive(engine as unknown as PlaybackEngine, video as HTMLVideoElement, {
    slug: "chan",
    isKick: true,
    onSteered: (tick) => ticks.push(tick),
    ...options,
  });
  stop = steering.stop;
  return steering;
};

beforeEach(() => {
  vi.useFakeTimers();
  useSettings.setState({ latencyReducer: true, latencyAuto: false, reducerMinThreshold: 1, reducerMaxThreshold: 2 });
  engine = new FakeEngine();
  video = { currentTime: 100, seeking: false, readyState: 4 };
  ticks = [];
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("steerLive", () => {
  it("speeds up behind live on Kick, and puts the speed back when it stops", () => {
    engine.ahead = 3;
    steer();
    vi.advanceTimersByTime(3_000);
    expect(engine.rate).toBeGreaterThan(1);
    stop();
    expect(engine.rate).toBe(1);
  });

  it("only measures on Twitch and with the reducer off", () => {
    engine.ahead = 3;
    steer({ isKick: false });
    vi.advanceTimersByTime(3_000);
    expect(engine.rate).toBe(1);
    expect(ticks.at(-1)).toMatchObject({ chasing: false, rate: 1 });
    expect(ticks.at(-1)?.latency).toBeCloseTo(3);
  });

  it("skips ahead when far behind", () => {
    engine.ahead = 20;
    steer();
    vi.advanceTimersByTime(250);
    expect(video.currentTime).toBeCloseTo(118.5);
  });

  it("nudges a stuck picture on and steers nothing in that tick", () => {
    video.readyState = 2;
    engine.ahead = 3;
    steer();
    vi.advanceTimersByTime(1_000);
    const before = ticks.length;
    vi.advanceTimersByTime(250);
    expect(video.currentTime).toBeCloseTo(100.1);
    expect(ticks).toHaveLength(before);
  });

  it("steers nothing in the tick in which the engine moved the playhead", () => {
    engine.sampled = true;
    steer();
    vi.advanceTimersByTime(1_000);
    expect(ticks).toEqual([]);
  });

  it("keeps the chosen speed while rewound, and drops it at live", () => {
    const rewind = { speed: 2, onLive: vi.fn(() => void (rewind.speed = 1)) };
    engine.timeshifted = true;
    engine.behind = 600;
    engine.ahead = 0.5;
    steer({ rewind: { speed: () => rewind.speed, onLive: rewind.onLive } });
    vi.advanceTimersByTime(250);
    expect(engine.rate).toBe(2);
    expect(engine.returnToLive).not.toHaveBeenCalled();
    engine.timeshifted = false;
    vi.advanceTimersByTime(250);
    expect(rewind.onLive).toHaveBeenCalledTimes(1);
    expect(engine.rate).toBe(1);
  });

  it("goes back to live when a sped-up rewind runs out of recording near it", () => {
    engine.timeshifted = true;
    engine.behind = 30;
    engine.ahead = 0.5;
    steer({ rewind: { speed: () => 2, onLive: () => undefined } });
    vi.advanceTimersByTime(250);
    expect(engine.returnToLive).toHaveBeenCalledTimes(1);
  });

  it("raises the safety margin when the buffer ran dry after the start, not before it", () => {
    const { reducer } = steer();
    engine.arrivedEnd = 100.1;
    engine.emit("waiting");
    expect(reducer.safetyMargin).toBe(0);
    engine.emit("playing");
    engine.emit("waiting");
    expect(reducer.safetyMargin).toBeGreaterThan(0);
  });
});
