import { describe, expect, it } from "vitest";
import { giftPower, kicksPower, raidPower, resubPower } from "./eventPower";

describe("event power", () => {
  it("throws no confetti for small gifts, resubs and Kicks", () => {
    expect(giftPower(1)).toBe(0);
    expect(giftPower(4)).toBe(0);
    expect(resubPower(11)).toBe(0);
    expect(kicksPower(99)).toBe(0);
  });

  it("starts at the first milestone and grows with it", () => {
    expect(giftPower(5)).toBeGreaterThan(0);
    expect(giftPower(50)).toBeGreaterThan(giftPower(10));
    expect(resubPower(12)).toBeGreaterThan(0);
    expect(resubPower(36)).toBeGreaterThan(resubPower(12));
    expect(kicksPower(100)).toBeGreaterThan(0);
    expect(kicksPower(5_000)).toBeGreaterThan(kicksPower(500));
  });

  it("always celebrates a raid, more for a big one", () => {
    expect(raidPower(0)).toBeGreaterThan(0);
    expect(raidPower(1_234)).toBeGreaterThan(raidPower(10));
  });
});
