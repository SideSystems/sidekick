import { describe, expect, it } from "vitest";
import { reelWish } from "./reelPlayback";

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
