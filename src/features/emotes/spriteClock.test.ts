import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { frameAt, frameTransform } from "./spriteClock";

describe("frameAt", () => {
  it("finds the frame showing at a time into the loop", () => {
    const ends = [100, 150, 200];
    expect(frameAt(ends, 0)).toBe(0);
    expect(frameAt(ends, 99)).toBe(0);
    expect(frameAt(ends, 100)).toBe(1);
    expect(frameAt(ends, 149.5)).toBe(1);
    expect(frameAt(ends, 199)).toBe(2);
  });
});

describe("frameTransform", () => {
  it("moves the sprite so the frame's cell shows", () => {
    expect(frameTransform(0, 2, 2)).toBe("translate(-0%, -0%)");
    expect(frameTransform(1, 2, 2)).toBe("translate(-50%, -0%)");
    expect(frameTransform(2, 2, 2)).toBe("translate(-0%, -50%)");
  });
});

describe("nextChangeAt", () => {
  it("gives the next frame boundary in the same clock", async () => {
    const { nextChangeAt } = await import("./spriteClock");
    expect(nextChangeAt([100, 200], 200, 50)).toBe(100);
    expect(nextChangeAt([100, 200], 200, 250)).toBe(300);
    expect(nextChangeAt([100], 100, 5)).toBe(Infinity);
  });
});

describe("the shared clock", () => {
  const info = { kind: "animated" as const, sprite: "x", width: 10, height: 10, columns: 2, durations: [100, 100] };
  let rafCalls = 0;
  let ioCallback: ((entries: { target: unknown; isIntersecting: boolean }[]) => void) | null = null;
  const doc = Object.assign(new EventTarget(), { hidden: false });

  function element() {
    const writes: string[] = [];
    let value = "";
    const style = {
      get transform() {
        return value;
      },
      set transform(v: string) {
        value = v;
        if (v) writes.push(v);
      },
    };
    return { el: { style } as unknown as HTMLElement, writes };
  }

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
    rafCalls = 0;
    ioCallback = null;
    doc.hidden = false;
    vi.stubGlobal("document", doc);
    vi.stubGlobal("requestAnimationFrame", (cb: (now: number) => void) => {
      rafCalls++;
      return setTimeout(() => cb(performance.now()), 16) as unknown as number;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("wakes_only_on_frame_changes", async () => {
    const { animateSprite } = await import("./spriteClock");
    const { el, writes } = element();
    const stop = animateSprite(el, info);
    vi.advanceTimersByTime(1000);
    expect(rafCalls).toBeLessThanOrEqual(12);
    expect(writes.length).toBeGreaterThanOrEqual(10);
    expect(writes.length).toBeLessThanOrEqual(11);
    stop();
  });

  it("resumes_offscreen_sprite_on_current_frame", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof ioCallback) {
          ioCallback = cb;
        }
        observe() {}
        unobserve() {}
      },
    );
    const { animateSprite, frameAt, frameTransform } = await import("./spriteClock");
    const { el, writes } = element();
    const stop = animateSprite(el, info);
    vi.advanceTimersByTime(20);
    ioCallback?.([{ target: el, isIntersecting: false }]);
    const before = writes.length;
    vi.advanceTimersByTime(350);
    expect(writes.length).toBe(before);
    ioCallback?.([{ target: el, isIntersecting: true }]);
    vi.advanceTimersByTime(20);
    expect(el.style.transform).toBe(frameTransform(frameAt([100, 200], performance.now() % 200), 2, 1));
    stop();
  });

  it("stops_when_document_hidden", async () => {
    const { animateSprite } = await import("./spriteClock");
    const { el, writes } = element();
    const stop = animateSprite(el, info);
    vi.advanceTimersByTime(20);
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
    const before = writes.length;
    vi.advanceTimersByTime(1000);
    expect(writes.length).toBe(before);
    stop();
  });
});

describe("frameGridMs", () => {
  it("batches emote frames to 25 Hz on Linux only", async () => {
    const { frameGridMs } = await import("./spriteClock");
    expect(frameGridMs("linux")).toBe(40);
    expect(frameGridMs("windows")).toBe(0);
    expect(frameGridMs("other")).toBe(0);
  });
});

describe("the shared clock on Linux", () => {
  let rafCalls = 0;
  const doc = Object.assign(new EventTarget(), { hidden: false });

  beforeEach(() => {
    vi.resetModules();
    vi.doMock("@/lib/platform", () => ({ platform: "linux" }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
    rafCalls = 0;
    vi.stubGlobal("document", doc);
    // Counts frames that ran: a request cancelled before its frame costs nothing.
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: (now: number) => void) =>
        setTimeout(() => {
          rafCalls++;
          cb(performance.now());
        }, 16) as unknown as number,
    );
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });

  afterEach(() => {
    vi.doUnmock("@/lib/platform");
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("wakes at most 25 times a second however many emotes change", async () => {
    const { animateSprite } = await import("./spriteClock");
    const el = () => ({ style: { transform: "" } }) as unknown as HTMLElement;
    const stops = [
      animateSprite(el(), { kind: "animated", sprite: "a", width: 1, height: 1, columns: 2, durations: [30, 30] }),
      animateSprite(el(), { kind: "animated", sprite: "b", width: 1, height: 1, columns: 2, durations: [70, 70] }),
      animateSprite(el(), { kind: "animated", sprite: "c", width: 1, height: 1, columns: 2, durations: [45, 45] }),
    ];
    vi.advanceTimersByTime(1000);
    expect(rafCalls).toBeLessThanOrEqual(26);
    for (const stop of stops) stop();
  });
});
