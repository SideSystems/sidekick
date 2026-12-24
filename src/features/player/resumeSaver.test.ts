import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaPlayer } from "./mediaPlayer";
import { resumePosition, savePosition } from "./resumePosition";
import { followResume } from "./resumeSaver";

/** A recording of 1000 s, as far as the saver looks at one. */
class FakeMedia extends EventTarget {
  readyState = 4;
  currentTime = 0;
  duration = 1000;

  at(seconds: number, event = "timeupdate"): void {
    this.currentTime = seconds;
    this.dispatchEvent(new Event(event));
  }
}

const follow = (media: FakeMedia) => followResume(media as unknown as MediaPlayer, "1");

describe("followResume", () => {
  let media: FakeMedia;
  let win: EventTarget;

  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
    vi.stubGlobal("window", (win = new EventTarget()));
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    media = new FakeMedia();
    savePosition("1", 500, 1000);
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  it("saves nothing while the recording opens", () => {
    media.readyState = 0;
    media.duration = NaN;
    const stop = follow(media);
    media.at(812);
    media.at(812, "pause");
    stop();
    expect(resumePosition("1")).toBe(500);
  });

  it("saves nothing at 0", () => {
    const stop = follow(media);
    media.at(0);
    media.at(0, "pause");
    stop();
    expect(resumePosition("1")).toBe(500);
  });

  it("saves on pause", () => {
    follow(media);
    media.at(812, "pause");
    expect(resumePosition("1")).toBe(812);
  });

  it("saves once in 5 s while it plays", () => {
    follow(media);
    media.at(600);
    vi.advanceTimersByTime(4_000);
    media.at(604);
    expect(resumePosition("1")).toBe(600);
    vi.advanceTimersByTime(1_000);
    media.at(605);
    expect(resumePosition("1")).toBe(605);
  });

  it("saves when the page goes away, and once more at the end", () => {
    const stop = follow(media);
    media.at(600);
    media.currentTime = 602;
    win.dispatchEvent(new Event("beforeunload"));
    expect(resumePosition("1")).toBe(602);
    media.currentTime = 603;
    stop();
    expect(resumePosition("1")).toBe(603);
    media.at(700, "pause");
    win.dispatchEvent(new Event("beforeunload"));
    expect(resumePosition("1")).toBe(603);
  });

  it("starts over only what was watched to its end", () => {
    follow(media);
    // The connection dropped: it stands still in the middle.
    media.at(700, "pause");
    expect(resumePosition("1")).toBe(700);
    media.at(1000, "pause");
    expect(resumePosition("1")).toBe(0);
  });
});
