import { expect, test, vi } from "vitest";
import { installPerfProbe, runningInfiniteAnimations } from "./perfProbe";

function anim(playState: string, iterations: number, animationName: string) {
  return {
    playState,
    animationName,
    effect: { getTiming: () => ({ iterations }), target: { tagName: "SPAN", classList: ["dot", "x"] } },
  };
}

test("lists only running animations that never end", () => {
  const doc = {
    getAnimations: () => [anim("running", Infinity, "signal-pulse"), anim("running", 1, "fade"), anim("paused", Infinity, "spin")],
  } as unknown as Pick<Document, "getAnimations">;
  expect(runningInfiniteAnimations(doc)).toEqual(["span.dot: signal-pulse"]);
});

test("installPerfProbe exposes the probe on the window", () => {
  const win = { document: { getAnimations: () => [anim("running", Infinity, "eq-bar")] } } as unknown as Window & {
    __sidekickPerf?: () => { infiniteAnimations: string[] };
  };
  installPerfProbe(win);
  expect(win.__sidekickPerf?.()).toEqual({ infiniteAnimations: ["span.dot: eq-bar"] });
});

test("startPerfLog reports animation frames and DOM changes per second", async () => {
  const { startPerfLog } = await import("./perfProbe");
  vi.useFakeTimers();
  const observer: { cb?: (records: { target: unknown }[]) => void } = {};
  const win = {
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 16) as unknown as number,
    MutationObserver: class {
      constructor(cb: (records: { target: unknown }[]) => void) {
        observer.cb = cb;
      }
      observe() {}
    },
    document: { documentElement: {}, getAnimations: () => [] },
  } as unknown as Window;
  const lines: string[] = [];
  startPerfLog(win, (line) => lines.push(line), 1000);
  win.requestAnimationFrame(() => {});
  win.requestAnimationFrame(() => {});
  const span = { tagName: "SPAN", classList: ["clock"] };
  observer.cb?.([{ target: span }, { target: span }, { target: { tagName: "DIV", classList: [] } }]);
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(lines).toEqual(["perf: rAF 2/s, DOM changes 3/s (span.clock 2, div 1), infinite animations: none"]);
});
