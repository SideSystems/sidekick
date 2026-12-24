import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FrameLoop } from "./frameLoop";

/** A 60 Hz display and the few browser globals the loop touches. */
const REFRESH_MS = 1000 / 60;
let frames: Map<number, (now: number) => void>;
let listeners: Map<string, Set<() => void>>;
let page: { hidden: boolean; focused: boolean };
let nextId: number;

const target = {
  addEventListener: (type: string, listener: () => void) => {
    listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
  },
  removeEventListener: (type: string, listener: () => void) => {
    listeners.get(type)?.delete(listener);
  },
};
const emit = (type: string) => listeners.get(type)?.forEach((listener) => listener());
const listening = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);

/** Lets `ms` pass, calling at each refresh the frames asked for before it. */
function run(ms: number): void {
  for (let refresh = 0; refresh < Math.round(ms / REFRESH_MS); refresh++) {
    vi.advanceTimersByTime(REFRESH_MS);
    const due = [...frames.values()];
    frames.clear();
    for (const frame of due) frame(performance.now());
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  frames = new Map();
  listeners = new Map();
  page = { hidden: false, focused: true };
  nextId = 0;
  vi.stubGlobal("requestAnimationFrame", (frame: (now: number) => void) => {
    frames.set(++nextId, frame);
    return nextId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("window", target);
  vi.stubGlobal("document", {
    ...target,
    get hidden() {
      return page.hidden;
    },
    hasFocus: () => page.focused,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const start = (frameMs: (focused: boolean) => number = () => 1000 / 30) => {
  const frame = vi.fn<(dt: number) => void>();
  const loop = new FrameLoop(frame, frameMs);
  loop.start();
  return { loop, frame };
};

describe("FrameLoop", () => {
  it("draws at the wanted rate", () => {
    const { frame } = start();
    run(1000);
    expect(frame.mock.calls.length).toBeGreaterThanOrEqual(28);
    expect(frame.mock.calls.length).toBeLessThanOrEqual(32);
  });

  it("never moves on by more than 0.1 s", () => {
    const { frame } = start();
    run(100);
    frame.mockClear();
    vi.advanceTimersByTime(5000);
    run(100);
    expect(frame.mock.calls[0]).toEqual([0.1]);
  });

  it("rests while hidden and goes on without a jump", () => {
    const { frame } = start();
    run(100);
    frame.mockClear();
    page.hidden = true;
    emit("visibilitychange");
    run(10_000);
    expect(frame).not.toHaveBeenCalled();
    page.hidden = false;
    emit("visibilitychange");
    expect(frames.size).toBe(1);
    run(100);
    expect(frame.mock.calls[0]![0]).toBeLessThan(0.1);
  });

  it("changes rate with the focus", () => {
    const { frame } = start((focused) => (focused ? 1000 / 30 : 250));
    page.focused = false;
    emit("blur");
    run(100);
    frame.mockClear();
    run(1000);
    expect(frame.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(frame.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("runs once however often it is started", () => {
    const { loop } = start();
    loop.start();
    expect(frames.size).toBe(1);
    expect(listening()).toBe(3);
  });

  it("stops for good", () => {
    const { loop, frame } = start();
    run(100);
    loop.stop();
    loop.stop();
    expect(frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(listening()).toBe(0);
    frame.mockClear();
    loop.start();
    run(500);
    expect(frame).not.toHaveBeenCalled();
  });
});
