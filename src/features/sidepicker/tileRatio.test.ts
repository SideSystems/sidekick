import { expect, it } from "vitest";
import { tileRatio } from "./tileRatio";

it("keeps a picture's shape but never makes its tile a thin strip", () => {
  expect(tileRatio(400, 300)).toBeCloseTo(4 / 3);
  expect(tileRatio(1920, 1080)).toBe(16 / 9);
  expect(tileRatio(1000, 40)).toBe(16 / 9);
  expect(tileRatio(100, 2000)).toBe(0.4);
  expect(tileRatio(0, 0)).toBe(1);
});
