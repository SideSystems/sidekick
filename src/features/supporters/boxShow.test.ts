import { describe, expect, it } from "vitest";
import { frameAt, SHOW } from "./boxShow";

const RARITIES = ["common", "rare", "epic", "legendary"] as const;
const { beats, open, suck, burst, end } = SHOW;
const afterBeat = (rarity: (typeof RARITIES)[number]) => beats.map((at) => Math.round(frameAt(rarity, 900, at + 300).level));

describe("the show of a daily box", () => {
  it("does not tell the piece before the last beat", () => {
    expect(RARITIES.map(afterBeat)).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 2],
      [0, 1, 3],
    ]);
  });

  it("keeps everyone waiting equally long, and never longer than six seconds", () => {
    expect(burst).toBeGreaterThan(3500);
    expect(end).toBeLessThan(6000);
  });

  it("holds its breath before a beat and lets go on it", () => {
    for (const at of beats) {
      expect(frameAt("common", 900, at - 1).strain).toBeGreaterThan(0.95);
      expect(frameAt("common", 900, at).strain).toBe(0);
      expect(frameAt("common", 900, at + 100).pulse).toBeCloseTo(0.1);
    }
    expect(frameAt("common", 900, beats[2]! - 1).charge).toBeLessThan(frameAt("common", 900, beats[2]! - 600).charge);
  });

  it("opens the heart, goes dark and only then bursts", () => {
    expect(open).toBeGreaterThan(beats[2]!);
    expect(open).toBeLessThan(suck);
    expect(suck).toBeLessThan(burst);
    expect(frameAt("epic", 900, burst - 1)).toMatchObject({ open: 1, burst: -1 });
    expect(frameAt("epic", 900, burst - 1).suck).toBeGreaterThan(0.95);
    expect(frameAt("epic", 900, burst + 500).burst).toBeCloseTo(0.5);
  });

  it("gathers light while the server draws, and lets go when it fails", () => {
    expect(frameAt(null, null, null).charge).toBe(0);
    expect(frameAt(null, 900, null).charge).toBeGreaterThan(frameAt(null, 200, null).charge);
    expect(frameAt(null, 60_000, null)).toMatchObject({ burst: -1, open: 0 });
  });
});
