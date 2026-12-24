import { expect, test, vi } from "vitest";
import { installPerfProbe, runningInfiniteAnimations, StallMeter, VideoFrames } from "./perfProbe";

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
    document: { documentElement: {}, hidden: false, getAnimations: () => [], querySelectorAll: () => [] },
  } as unknown as Window;
  const lines: string[] = [];
  startPerfLog(win, (line) => lines.push(line), 1000);
  win.requestAnimationFrame(() => {});
  win.requestAnimationFrame(() => {});
  const span = { tagName: "SPAN", classList: ["clock"] };
  observer.cb?.([{ target: span }, { target: span }, { target: { tagName: "DIV", classList: [] } }]);
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(lines).toEqual([
    "perf: rAF 2/s, DOM changes 3/s (span.clock 2, div 1), infinite animations: none, longest stall 0 ms, videos: none",
  ]);
});

test("a late timer is a stall, unless the window is hidden", () => {
  const meter = new StallMeter(200);
  meter.tick(0, false);
  meter.tick(200, false);
  meter.tick(900, false);
  expect(meter.take()).toBe(500);
  expect(meter.take()).toBe(0);
  meter.tick(5000, true);
  meter.tick(5200, false);
  expect(meter.take()).toBe(0);
});

test("counts the frames each playing video dropped since the last time", () => {
  const video = (total: number, dropped: number, paused = false) => ({
    paused,
    videoWidth: 1280,
    videoHeight: 720,
    getVideoPlaybackQuality: () => ({ totalVideoFrames: total, droppedVideoFrames: dropped }),
  });
  const one = video(300, 3);
  const frames = new VideoFrames();
  expect(frames.take([one, video(9, 9, true)] as unknown as HTMLVideoElement[])).toEqual(["1280x720 dropped 3 of 300"]);
  one.getVideoPlaybackQuality = () => ({ totalVideoFrames: 600, droppedVideoFrames: 4 });
  expect(frames.take([one] as unknown as HTMLVideoElement[])).toEqual(["1280x720 dropped 1 of 300"]);
  one.getVideoPlaybackQuality = () => ({ totalVideoFrames: 50, droppedVideoFrames: 0 });
  expect(frames.take([one] as unknown as HTMLVideoElement[])).toEqual(["1280x720 dropped 0 of 50"]);
});
