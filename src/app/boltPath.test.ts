import { describe, expect, it } from "vitest";
import { boltPath } from "./boltPath";

/** A fixed sequence instead of Math.random, so the bolt is the same every run. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const points = (d: string) => d.split(/\s*[ML]\s*/).filter(Boolean);

describe("boltPath", () => {
  it("starts at a and ends at b, with 64 segments on the main line", () => {
    const d = boltPath([10, 20], [310, 40], 0.4, () => 0.9);
    const main = points(d.split(" M")[0]!);
    expect(main[0]).toBe("10.0 20.0");
    expect(main.at(-1)).toBe("310.0 40.0");
    expect(main).toHaveLength(65);
  });

  it("adds a branch as a second subpath most of the time", () => {
    expect(boltPath([0, 0], [0, 300], 0.45, () => 0.5).split("M")).toHaveLength(3);
    expect(boltPath([0, 0], [0, 300], 0.45, () => 0.9).split("M")).toHaveLength(2);
  });

  it("never yields NaN, even for a zero-length bolt", () => {
    expect(boltPath([5, 5], [5, 5], 0.5, seeded(7))).not.toMatch(/NaN/);
    expect(boltPath([0, 0], [200, 400], 0.45, seeded(42))).not.toMatch(/NaN/);
  });
});
