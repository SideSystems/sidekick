import { describe, expect, it } from "vitest";
import { followPause, reelWish, togglePlayback } from "./reelPlayback";

describe("reelWish", () => {
  it("keeps the neighbours silent and hidden", () => {
    for (const settled of [true, false])
      expect(reelWish({ active: false, settled, pausedByUser: false })).toEqual({ play: false, shown: false });
  });

  it("plays the one in view at once, and shows it when the feed stands still", () => {
    expect(reelWish({ active: true, settled: false, pausedByUser: false })).toEqual({ play: true, shown: false });
    expect(reelWish({ active: true, settled: true, pausedByUser: false })).toEqual({ play: true, shown: true });
  });

  it("goes on showing the one the viewer paused", () => {
    expect(reelWish({ active: true, settled: true, pausedByUser: true })).toEqual({ play: false, shown: true });
  });
});

/** Like a `<video>`: `paused` changes at once, the event comes later (`flush`). */
class FakeMedia extends EventTarget {
  paused = true;
  private queue: string[] = [];
  play() {
    if (this.paused) this.queue.push("play");
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    if (!this.paused) this.queue.push("pause");
    this.paused = true;
  }
  flush() {
    for (const type of this.queue.splice(0)) this.dispatchEvent(new Event(type));
  }
}

describe("togglePlayback", () => {
  it("starts a reel that something else paused, a media key say", () => {
    const media = new FakeMedia();
    void media.play();
    media.pause();
    togglePlayback(media);
    expect(media.paused).toBe(false);
    togglePlayback(media);
    expect(media.paused).toBe(true);
  });

  it("does not mind a refused start", async () => {
    togglePlayback({ paused: true, play: () => Promise.reject(new Error("refused")), pause: () => undefined });
    await Promise.resolve();
  });
});

describe("followPause", () => {
  it("tells of every pause and start, whoever asked for it, until stopped", () => {
    const media = new FakeMedia();
    const seen: boolean[] = [];
    const stop = followPause(media, (paused) => seen.push(paused));
    void media.play();
    media.flush();
    media.pause();
    media.flush();
    expect(seen).toEqual([false, true]);
    stop();
    void media.play();
    media.flush();
    expect(seen).toEqual([false, true]);
  });

  it("is not fooled by the late event of a pause that is already over", () => {
    const media = new FakeMedia();
    void media.play();
    media.flush();
    // Scrolled away and straight back.
    media.pause();
    void media.play();
    const seen: boolean[] = [];
    followPause(media, (paused) => seen.push(paused));
    media.flush();
    expect(seen).not.toContain(true);
  });
});
