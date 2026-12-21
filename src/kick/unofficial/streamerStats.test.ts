import { describe, expect, it } from "vitest";
import { dayOf, parseSubStats } from "./streamerStats";

describe("streamer stats", () => {
  it("names local calendar days", () => {
    const now = new Date(2026, 11, 14, 0, 30);
    expect(dayOf(now)).toBe("2026-12-14");
    expect(dayOf(now, 14)).toBe("2026-11-30");
  });

  it("reads Kick's daily sub stats", () => {
    const day = (d: string, subs: number) => ({ day: d, total_subscriptions: subs, total_renewals: 1, total_gifts: 2, total_revenue: 9 });
    const stats = parseSubStats({
      data: { stats: { days: [day("2026-12-13", 3), day("2026-12-14", 0)], total_subscriptions: 3, total_renewals: 2, total_gifts: 4 } },
    });
    expect(stats).toEqual({
      days: [
        { day: "2026-12-13", subs: 3, renewals: 1, gifts: 2 },
        { day: "2026-12-14", subs: 0, renewals: 1, gifts: 2 },
      ],
      subs: 3,
      renewals: 2,
      gifts: 4,
    });
  });
});
