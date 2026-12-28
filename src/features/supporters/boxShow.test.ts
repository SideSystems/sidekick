import { describe, expect, it } from "vitest";
import { frameAt, showTimes } from "./boxShow";

const RARITIES = ["common", "rare", "epic", "legendary"] as const;

describe("the show of a daily box", () => {
  it("climbs one colour per rarity and never above the piece", () => {
    expect(RARITIES.map((rarity) => showTimes(rarity).steps.length)).toEqual([0, 1, 2, 3]);
    for (const [level, rarity] of RARITIES.entries()) {
      const { end } = showTimes(rarity);
      for (let ms = 0; ms <= end; ms += 20) expect(frameAt(rarity, 900, ms).level).toBeLessThanOrEqual(level);
      expect(frameAt(rarity, 900, end).level).toBe(level);
    }
  });

  it("opens the heart, goes dark and only then bursts", () => {
    for (const rarity of RARITIES) {
      const { open, suck, burst, end } = showTimes(rarity);
      expect(open).toBeLessThan(suck);
      expect(suck).toBeLessThan(burst);
      expect(frameAt(rarity, 900, burst - 1)).toMatchObject({ open: 1, burst: -1 });
      expect(frameAt(rarity, 900, burst - 1).suck).toBeGreaterThan(0.95);
      expect(frameAt(rarity, 900, burst + 500).burst).toBeCloseTo(0.5);
      expect(end).toBeGreaterThan(burst);
    }
  });

  it("is short for a common piece and never longer than six seconds", () => {
    expect(showTimes("common").end).toBeLessThan(2500);
    expect(showTimes("legendary").end).toBeLessThan(6000);
  });

  it("gathers light while the server draws, and lets go when it fails", () => {
    expect(frameAt(null, null, null).charge).toBe(0);
    expect(frameAt(null, 900, null).charge).toBeGreaterThan(frameAt(null, 200, null).charge);
    expect(frameAt(null, 60_000, null)).toMatchObject({ burst: -1, open: 0 });
  });
});
