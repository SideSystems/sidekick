import { describe, expect, it } from "vitest";
import { ART_W, LeafSim, artScale, leafBudget } from "./leafFall";
import { rng } from "./starSky";

describe("the falling leaves", () => {
  const run = (seconds: number, each?: (sim: LeafSim) => void) => {
    const sim = new LeafSim(rng(7));
    for (let t = 0; t < seconds; t += 1 / 30) {
      sim.step(1 / 30);
      each?.(sim);
    }
    return sim;
  };

  it("keeps the same number of leaves and lets no spark outlive its life", () => {
    const count = new LeafSim(rng(7)).leaves.length;
    const sim = run(120, (s) => expect(s.sparks.length).toBeLessThan(150));
    expect(sim.leaves).toHaveLength(count);
    expect(sim.sparks.every((p) => p.age < p.life)).toBe(true);
  });

  it("burns leaves only past the samurai, and never the ones at the lens", () => {
    let burned = 0;
    run(60, ({ leaves }) => {
      for (const l of leaves) {
        if (!l.burn) continue;
        burned++;
        expect(l.front).toBe(false);
        // The wind can sway a leaf back a little after it caught fire.
        expect(l.x).toBeGreaterThan(ART_W * 0.5);
        expect(l.age).toBeLessThanOrEqual(l.life + 0.1);
      }
    });
    expect(burned).toBeGreaterThan(0);
  });

  it("covers the window whichever way it is the longer one", () => {
    expect(artScale(1600, 900)).toBe(1);
    expect(artScale(3440, 1440)).toBeCloseTo(2.15);
    expect(artScale(800, 900)).toBe(1);
  });

  it("runs smoothly only in a focused window, and stays light on Linux", () => {
    expect(leafBudget("windows", true)).toBeCloseTo(1000 / 60);
    expect(leafBudget("windows", false)).toBeCloseTo(1000 / 30);
    expect(leafBudget("linux", true)).toBeCloseTo(1000 / 15);
  });
});
