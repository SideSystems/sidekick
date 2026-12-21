import { describe, expect, it, vi } from "vitest";

// Each channel has clips c0..c(n-1) of the last month on pages of two, and `all` adds one older clip; rivercat has none.
const sizes: Record<string, number> = { a: 5, b: 1, rivercat: 0 };
vi.mock("@/kick/unofficial/channelMedia", () => ({
  getChannelClips: async (key: string, _sort: string, cursor: string | null, time: string) => {
    const ids =
      time === "all" ? (sizes[key] ? [`${key}0`, `${key}-old`] : []) : Array.from({ length: sizes[key] ?? 0 }, (_, i) => `${key}${i}`);
    const start = Number(cursor ?? 0);
    const end = time === "all" ? ids.length : start + 2;
    return { clips: ids.slice(start, end).map((id) => ({ id })), nextCursor: end < ids.length ? String(end) : null };
  },
  getTopClips: async () => ({ clips: [], nextCursor: null }),
}));
vi.mock("@/kick/unofficial/categories", () => ({ getLivestreams: async () => ({ streams: [], next: null }) }));
vi.mock("@/features/wrapped/activity", () => ({ readActivity: async () => ({ days: {} }) }));

const { channelSource, interleave, rankChannels, watchTotals } = await import("./reelsFeed");

describe("the reels feed", () => {
  it("adds up the seconds watched over every day", () => {
    const activity = {
      days: {
        "2026-12-01": { watch: { rivercat: 100, spajkk: 50 } },
        "2026-12-02": { watch: { rivercat: 20, haiset: 300 } },
      },
    } as never;
    expect([...watchTotals(activity)]).toEqual([
      ["rivercat", 120],
      ["spajkk", 50],
      ["haiset", 300],
    ]);
  });

  it("puts the channels watched most first, then the rest in follow order", () => {
    const watched = new Map([
      ["b", 10],
      ["d", 500],
    ]);
    expect(rankChannels(["a", "b", "c", "d", "e"], watched)).toEqual(["d", "b", "a", "c", "e"]);
  });

  it("takes one clip from each channel in turn", () => {
    expect(interleave([["h1", "h2", "h3"], ["s1"], ["x1", "x2"]])).toEqual(["h1", "s1", "x1", "h2", "x2", "h3"]);
    expect(interleave([])).toEqual([]);
  });

  it("goes on page after page until every channel is used up, the month first, then all time, never a clip twice", async () => {
    const source = channelSource(["month", "all"], [{ key: "a" }, { key: "b" }, { key: "rivercat" }]);
    const pages: string[][] = [];
    while (!source.done) pages.push((await source.next()).map((r) => r.clip.id));
    expect(pages.filter((p) => p.length > 0)).toEqual([
      ["a0", "b0", "a1", "b-old", "a2"],
      ["a3", "a4", "a-old"],
    ]);
  });
});
