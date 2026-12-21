import { describe, expect, it } from "vitest";
import { rng } from "@/app/starSky";
import { logoPieces, type Point } from "./metroShards";

const inside = ([x, y]: Point, poly: readonly Point[]) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

describe("the logo's shards", () => {
  it("fit together with no gap and no overlap", () => {
    const pieces = logoPieces(8, 3, rng(9));
    expect(pieces).toHaveLength(24);
    for (let x = 0.5; x < 100; x += 2.3) {
      for (let y = 0.5; y < 100; y += 3.1) {
        expect(pieces.filter((p) => inside([x, y], p.points))).toHaveLength(1);
      }
    }
  });
});
