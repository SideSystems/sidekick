import { describe, expect, it } from "vitest";
import { applySubsetOrder, railSections, type RailFollow } from "./favoritesOrder";

const follow = (slug: string, userId: number) => ({ slug, userId, name: slug });
const follows = [follow("anna", 1), follow("bob", 2), follow("cyril", 3), follow("dora", 4), follow("eve", 5)];

describe("railSections", () => {
  const streams = new Map([
    ["anna", { viewers: 10 }],
    ["cyril", { viewers: 500 }],
    ["dora", { viewers: 50 }],
  ]);

  it("keeps a Kick and a Twitch channel of the same name apart, favorites saved as bare slugs staying Kick", () => {
    const both: RailFollow[] = [follow("xqc", 9), { ...follow("xqc", 9), platform: "twitch" }];
    const live = new Map([
      ["xqc", { viewers: 1 }],
      ["twitch:xqc", { viewers: 2 }],
    ]);
    const sections = railSections(both, live, ["xqc"]);
    expect(sections.favorites.map((f) => f.follow.platform ?? "kick")).toEqual(["kick"]);
    expect(sections.live.map((f) => f.follow.platform)).toEqual(["twitch"]);
  });

  it("puts live favorites in the user's order above the other live channels", () => {
    const sections = railSections(follows, streams, ["dora", "anna", "eve"]);
    expect(sections.favorites.map((f) => f.follow.slug)).toEqual(["dora", "anna"]);
    expect(sections.live.map((f) => f.follow.slug)).toEqual(["cyril"]);
  });

  it("lists offline favorites first, in order, then the rest by name", () => {
    const sections = railSections(follows, streams, ["eve"]);
    expect(sections.offline.map((f) => f.slug)).toEqual(["eve", "bob"]);
  });

  it("has no favorites section without a live favorite", () => {
    const sections = railSections(follows, streams, ["bob", "eve"]);
    expect(sections.favorites).toEqual([]);
    expect(sections.live.map((f) => f.follow.slug)).toEqual(["cyril", "dora", "anna"]);
  });

  it("ignores favorites that are no longer followed", () => {
    expect(railSections(follows, streams, ["gone"]).favorites).toEqual([]);
  });
});

describe("applySubsetOrder", () => {
  it("rearranges only the subset's places", () => {
    expect(applySubsetOrder(["a", "b", "c", "d"], ["d", "a"])).toEqual(["d", "b", "c", "a"]);
  });
  it("keeps the order when nothing moved", () => {
    expect(applySubsetOrder(["a", "b", "c"], ["a", "c"])).toEqual(["a", "b", "c"]);
  });
});
