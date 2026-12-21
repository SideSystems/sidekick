import { describe, expect, it } from "vitest";
import { pick, SCENE_QUIPS, SCENE_TITLES } from "./errorScenes";

describe("pick", () => {
  it("takes the item the random number points at, including the ends", () => {
    expect(pick(["a", "b", "c"], () => 0)).toBe("a");
    expect(pick(["a", "b", "c"], () => 0.5)).toBe("b");
    expect(pick(["a", "b", "c"], () => 0.999999)).toBe("c");
    expect(pick(["a", "b", "c"], () => 1)).toBe("c");
  });

  it("refuses an empty list", () => {
    expect(() => pick([])).toThrow();
  });
});

describe("the lines for the pages", () => {
  it("has several different headlines and quips for each kind of page", () => {
    for (const lines of [...Object.values(SCENE_TITLES), ...Object.values(SCENE_QUIPS)]) {
      expect(lines.length).toBeGreaterThanOrEqual(4);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });
});
