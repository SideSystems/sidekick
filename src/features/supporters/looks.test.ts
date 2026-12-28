import { describe, expect, it } from "vitest";
import { nameCss, PALETTES, tierFor } from "./looks";

describe("tierFor", () => {
  it.each([
    [0, 0],
    [89, 0],
    [90, 1],
    [179, 1],
    [180, 2],
    [365, 3],
    [729, 3],
    [730, 4],
    [5000, 4],
  ])("%i days of support give heart %i", (days, tier) => {
    expect(tierFor(days)).toBe(tier);
  });
});

describe("nameCss", () => {
  const { a, b } = PALETTES.ocean;

  it("solid only sets the colour", () => {
    expect(nameCss("ocean", "solid")).toEqual({ color: b });
  });

  it("gradient shows through the letters", () => {
    expect(nameCss("ocean", "gradient")).toMatchObject({
      backgroundImage: `linear-gradient(90deg, ${a}, ${b})`,
      backgroundClip: "text",
      WebkitBackgroundClip: "text",
      color: "transparent",
    });
  });

  it("halves change colour in the middle", () => {
    expect(nameCss("ocean", "halves").backgroundImage).toBe(`linear-gradient(90deg, ${a} 50%, ${b} 50%)`);
  });
});
