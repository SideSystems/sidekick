import { describe, expect, it } from "vitest";
import { makeSky, skyBudget, starAlpha } from "./starSky";

describe("the night sky", () => {
  const sky = makeSky(1440, 900, true);

  it("lets only a few stars twinkle, and slowly", () => {
    const twinkling = sky.stars.filter((s) => s.amp > 0);
    expect(twinkling.length / sky.stars.length).toBeLessThan(0.1);
    // The fastest wave stays under ~0.25 Hz.
    for (const s of twinkling) expect(Math.max(...s.f)).toBeLessThan(1.6);
  });

  it("keeps a steady star's brightness and a twinkling one's within its range", () => {
    const steady = sky.stars.find((s) => s.amp === 0)!;
    expect(starAlpha(steady, 12.3, 0.5)).toBe(steady.al);
    const lively = sky.stars.find((s) => s.amp > 0)!;
    for (let t = 0; t < 60; t += 0.5) {
      const a = starAlpha(lively, t, 1);
      expect(a).toBeGreaterThan(0);
      expect(a).toBeLessThanOrEqual(lively.al);
    }
  });

  it("is the same sky every time", () => {
    expect(makeSky(1440, 900, true).stars.slice(0, 5)).toEqual(sky.stars.slice(0, 5));
  });

  it("caps frame rate and pixel ratio on Linux to keep WebKitGTK light", () => {
    expect(skyBudget("linux", 2)).toEqual({ frameMs: 1000 / 15, dpr: 1 });
    expect(skyBudget("linux", 2, false)).toEqual({ frameMs: 250, dpr: 1 });
    expect(skyBudget("windows", 2)).toEqual({ frameMs: 1000 / 30, dpr: 2 });
    expect(skyBudget("windows", 2, false)).toEqual({ frameMs: 1000 / 30, dpr: 2 });
    expect(skyBudget("windows", 3)).toEqual({ frameMs: 1000 / 30, dpr: 2 });
  });
});
