import { describe, expect, it } from "vitest";
import { summarize } from "./wrappedStats";
import type { WrapChannel } from "./wrappedData";

const now = new Date(2026, 11, 2);
const ch = (slug: string, platform: "kick" | "twitch", since: Date | null, subMonths = 0): WrapChannel => ({
  slug,
  name: slug,
  avatarUrl: null,
  platform,
  since: since?.getTime() ?? null,
  subMonths,
});

const data = {
  channels: [
    ch("old", "kick", new Date(2022, 2, 14), 14),
    ch("mid", "kick", new Date(2024, 0, 11), 8),
    ch("new", "kick", new Date(2026, 5, 3)),
    ch("tw", "twitch", new Date(2026, 5, 20)),
    ch("unknown", "kick", null),
  ],
  emotes: [],
};

describe("summarize", () => {
  it("counts per platform, orders by follow age and sub length, and bins this year's follows by month", () => {
    const s = summarize(data, "all", now);
    expect([s.total, s.kick, s.twitch]).toEqual([5, 4, 1]);
    expect(s.oldest.map((c) => c.slug)).toEqual(["old", "mid", "new", "tw"]);
    expect(s.subs.map((c) => c.slug)).toEqual(["old", "mid"]);
    expect(s.months).toHaveLength(12);
    expect(s.months[5]).toBe(2);
    expect(s.newThisYear).toBe(2);
  });

  it("keeps only the chosen platform", () => {
    const s = summarize(data, "twitch", now);
    expect([s.total, s.subs.length, s.newThisYear]).toEqual([1, 0, 1]);
  });

  it("names a collector type", () => {
    expect(summarize(data, "all", now).type).toBe("rookie-hunter");
    expect(summarize(data, "kick", now).type).toBe("sub-collector");
  });
});
