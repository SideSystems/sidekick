import { describe, expect, it } from "vitest";
import { giftBadgeUrl } from "./giftBadges";

describe("giftBadgeUrl", () => {
  it("has no badge for no gifts", () => {
    expect(giftBadgeUrl(0)).toBeNull();
    expect(giftBadgeUrl(Number.NaN)).toBeNull();
  });

  it("changes at Kick's steps: 1, 5, 10, 25, 50, 100, then every 50, then every 1000", () => {
    const at = (n: number) => giftBadgeUrl(n);
    expect(at(1)).toBe(at(4));
    for (const edge of [5, 10, 25, 50, 100, 150, 200, 950, 1000, 2000, 5000]) expect(at(edge)).not.toBe(at(edge - 1));
    expect(at(1999)).toBe(at(1000));
    expect(at(5000)).toBe(at(99_999));
  });

  it("is a picture of its own colour at each step", () => {
    expect(giftBadgeUrl(1)).toContain("data:image/svg+xml");
    expect(new Set([1, 5, 10, 25, 50, 100].map(giftBadgeUrl)).size).toBe(6);
  });
});
