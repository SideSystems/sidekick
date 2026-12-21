import { describe, expect, it, vi } from "vitest";
import { HlsEngine } from "./hlsEngine";
import type { PlaybackEngine } from "./playbackEngine";

/** The parts of a <video> the engine delegates to (Vitest runs in node: no DOM, so an EventTarget stands in for the element). */
function fakeVideo() {
  const video = Object.assign(new EventTarget(), {
    volume: 1,
    muted: false,
    playbackRate: 1,
    paused: true,
    currentTime: 0,
    buffered: { length: 1, start: () => 0, end: () => 12.5 },
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
  });
  return video;
}

const handlers = { onQualities: () => undefined, onLevelPlaying: () => undefined, onNeedsNewSource: () => undefined };

function engineFor(video: ReturnType<typeof fakeVideo>): PlaybackEngine {
  return new HlsEngine(video as unknown as HTMLVideoElement, handlers, { preference: "auto", lowLatency: true });
}

describe("PlaybackEngine (hls)", () => {
  it("hls engine reports playing/pause/time through on()", () => {
    const video = fakeVideo();
    const engine = engineFor(video);
    expect(engine.kind).toBe("hls");
    const playing = vi.fn();
    const pause = vi.fn();
    const waiting = vi.fn();
    const time = vi.fn();
    const offPlaying = engine.on("playing", playing);
    engine.on("pause", pause);
    engine.on("waiting", waiting);
    const offTime = engine.on("time", time);

    video.dispatchEvent(new Event("playing"));
    video.dispatchEvent(new Event("pause"));
    video.dispatchEvent(new Event("waiting"));
    video.dispatchEvent(new Event("timeupdate"));
    video.dispatchEvent(new Event("seeking"));
    expect(playing).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(time).toHaveBeenCalledTimes(2);

    offPlaying();
    offTime();
    video.dispatchEvent(new Event("playing"));
    video.dispatchEvent(new Event("timeupdate"));
    video.dispatchEvent(new Event("seeking"));
    expect(playing).toHaveBeenCalledTimes(1);
    expect(time).toHaveBeenCalledTimes(2);
  });

  it("delegates volume, rate, play state and buffer to the video", async () => {
    const video = fakeVideo();
    const engine = engineFor(video);
    engine.setVolume(0.4, true);
    expect(video.volume).toBe(0.4);
    expect(video.muted).toBe(true);

    engine.setRate(1.05);
    expect(video.playbackRate).toBe(1.05);
    expect(engine.rate).toBe(1.05);

    expect(engine.paused).toBe(true);
    await engine.play();
    expect(video.play).toHaveBeenCalledTimes(1);
    engine.pause();
    expect(video.pause).toHaveBeenCalledTimes(1);

    video.currentTime = 10;
    expect(engine.bufferAhead()).toBeCloseTo(2.5);
  });
});
