import { describe, expect, it } from "vitest";
import { seekBy, type MediaPlayer } from "./mediaPlayer";

const from = (currentTime: number, duration: number, step: number) => {
  const media = { currentTime, duration } as MediaPlayer;
  seekBy(media, step);
  return media.currentTime;
};

describe("seekBy", () => {
  it("stays within the recording", () => {
    expect(from(100, 1000, 10)).toBe(110);
    expect(from(995, 1000, 10)).toBe(1000);
    expect(from(5, 1000, -10)).toBe(0);
  });

  it("moves on from the saved spot while the length is unknown", () => {
    expect(from(812, NaN, 10)).toBe(822);
    expect(from(812, NaN, -10)).toBe(802);
  });

  it("leaves a <video> alone that is still opening, which knows no spot yet", () => {
    expect(from(0, NaN, 10)).toBe(0);
  });
});
