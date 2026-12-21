import { describe, expect, it } from "vitest";
import { steppedVolume } from "./volumeStep";

describe("steppedVolume", () => {
  it("snaps to the nearest multiple of 5 in the pressed direction", () => {
    expect(steppedVolume(0.72, 1)).toBe(0.75);
    expect(steppedVolume(0.72, -1)).toBe(0.7);
    expect(steppedVolume(0.71, 1)).toBe(0.75);
    expect(steppedVolume(0.74, -1)).toBe(0.7);
  });

  it("moves by 5 from a multiple of 5", () => {
    expect(steppedVolume(0.7, 1)).toBe(0.75);
    expect(steppedVolume(0.7, -1)).toBe(0.65);
  });

  it("stays between 0 and 100", () => {
    expect(steppedVolume(0.98, 1)).toBe(1);
    expect(steppedVolume(1, 1)).toBe(1);
    expect(steppedVolume(0.03, -1)).toBe(0);
    expect(steppedVolume(0, -1)).toBe(0);
  });
});
