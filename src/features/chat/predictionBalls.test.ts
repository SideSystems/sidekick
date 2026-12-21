import { describe, expect, it } from "vitest";
import { BALL_CAP, ballsFor } from "./predictionBalls";

describe("ballsFor", () => {
  it("is a ball per point while there are few points", () => {
    expect(ballsFor(10, 10)).toBe(10);
    expect(ballsFor(3, 13)).toBe(3);
    expect(ballsFor(0, 13)).toBe(0);
    expect(ballsFor(0, 0)).toBe(0);
  });

  it("keeps the split once there are more points than the container holds", () => {
    const a = ballsFor(793_300, 984_400);
    const b = ballsFor(191_100, 984_400);
    expect(a + b).toBeLessThanOrEqual(BALL_CAP + 1);
    expect(a / (a + b)).toBeCloseTo(0.81, 1);
  });

  it("always shows an outcome somebody bet on", () => {
    expect(ballsFor(1, 1_000_000)).toBe(1);
  });
});
