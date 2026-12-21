import { describe, expect, it } from "vitest";
import { rng } from "@/app/starSky";
import { inkDrops, leafFall, slash } from "./slash";

const points = (path: string) => [...path.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map(([, x, y]) => [Number(x), Number(y)] as const);

describe("the cut through the dark", () => {
  it("covers the whole screen until the halves part", () => {
    const cut = slash(1360, 820);
    const left = points(cut.left);
    const right = points(cut.right);
    expect(left.slice(0, 2)).toEqual(right.slice(0, 2));
    expect(left[0]![1]).toBeLessThan(0);
    expect(left[1]![1]).toBeGreaterThan(820);
    expect(left.slice(2).map(([x]) => x)).toEqual([-680, -680]);
    expect(right.slice(2).map(([x]) => x)).toEqual([2040, 2040]);
  });

  it("goes through the leaf, which comes to rest in the middle, sharp and at its own size", () => {
    const [from, to] = points(slash(1360, 820).left);
    expect([(from![0] + to![0]) / 2, (from![1] + to![1]) / 2]).toEqual([680, 410]);
    const last = leafFall().body.at(-1)!;
    expect(last.transform).toMatch(/^translate\(-?0\.00vmin, -?0\.00vh\) scale\(1\.000\)$/);
    expect(last.filter).toBe("blur(0.00px)");
  });

  it("starts the leaf above the screen", () => {
    expect(Number(/, (-?[\d.]+)vh/.exec(String(leafFall().body[0]!.transform))![1])).toBeLessThan(-62);
  });

  it("throws the ink the way the blade goes", () => {
    expect(inkDrops(1000, rng(3)).every((drop) => drop.dx > 0)).toBe(true);
  });
});
