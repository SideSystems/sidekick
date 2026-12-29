import { describe, expect, it } from "vitest";
import { LEAD_MS, trackAt } from "./boxSounds";
import { SHOW } from "./boxShow";

describe("the sound of a daily box", () => {
  it("waits for nothing when the piece came at once", () => {
    expect(trackAt(-LEAD_MS)).toEqual({ in: 0, offset: 0 });
  });

  it("leaves out the beginning when the server took its time", () => {
    expect(trackAt(-200).in).toBe(0);
    expect(trackAt(-200).offset).toBeCloseTo((LEAD_MS - 200) / 1000);
  });

  it("jumps with a skip to the dark before the burst", () => {
    const { suck } = SHOW;
    expect(trackAt(suck)).toEqual({ in: 0, offset: (LEAD_MS + suck) / 1000 });
  });

  it("starts later when the light still gathers", () => {
    expect(trackAt(-LEAD_MS - 300)).toEqual({ in: 0.3, offset: 0 });
  });
});
