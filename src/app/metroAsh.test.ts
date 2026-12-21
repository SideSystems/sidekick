import { describe, expect, it } from "vitest";
import { AshSim, coldAt } from "./metroAsh";
import { rng } from "./starSky";

describe("the Metro 2039 embers and snow", () => {
  const run = (seconds: number, each?: (sim: AshSim) => void) => {
    const sim = new AshSim(rng(3));
    for (let t = 0; t < seconds; t += 1 / 30) {
      sim.step(1 / 30);
      each?.(sim);
    }
    return sim;
  };

  it("keeps the snow steady and lets nothing pile up", () => {
    const count = new AshSim(rng(3)).flakes.length;
    const sim = run(120, (s) => {
      expect(s.embers.length).toBeLessThan(200);
      expect(s.chips.length).toBeLessThanOrEqual(16);
    });
    expect(sim.flakes).toHaveLength(count);
    expect(sim.embers.every((e) => e.age < e.life)).toBe(true);
  });

  it("melts the snow before the fire and lets the embers rise", () => {
    run(30, ({ flakes, embers, w }) => {
      for (const f of flakes) expect(coldAt(f.x, w)).toBeGreaterThan(0);
      for (const e of embers) expect(e.vy).toBeLessThan(0);
    });
  });
});
