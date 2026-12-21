import { describe, expect, it } from "vitest";
import { rateLimitFor, rateState } from "./rateLimit";

describe("rate limit", () => {
  it("depends on role and slow mode", () => {
    expect(rateLimitFor(false, null)).toEqual({ max: 5, windowMs: 5000 });
    expect(rateLimitFor(true, null)).toEqual({ max: 10, windowMs: 5000 });
    expect(rateLimitFor(false, 30)).toEqual({ max: 1, windowMs: 30_000 });
    expect(rateLimitFor(true, 30)).toEqual({ max: 10, windowMs: 5000 });
  });

  it("counts messages inside the window", () => {
    const limit = rateLimitFor(false, null);
    expect(rateState([], limit, 10_000)).toEqual({ available: 5, rechargeMs: 0 });
    expect(rateState([6_000, 7_000, 9_000], limit, 10_000)).toEqual({ available: 2, rechargeMs: 1_000 });
    expect(rateState([1_000, 2_000], limit, 10_000)).toEqual({ available: 5, rechargeMs: 0 });
  });
});
