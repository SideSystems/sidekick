import { describe, expect, it } from "vitest";
import type { DropCampaign } from "@/kick/unofficial/drops";
import { groupDrops, isStarted, matchesDrops } from "./dropGroups";

const campaign = (id: string, game: string | null, reward = "Skin"): DropCampaign => ({
  id,
  name: `Campaign ${id}`,
  status: "active",
  startsAt: null,
  endsAt: null,
  category: game ? { id: 1, name: game, slug: game.toLowerCase(), imageUrl: "https://x/box.jpg" } : null,
  organization: { name: "Studio", logoUrl: null },
  channels: [{ slug: "one", username: "StreamerOne", avatarUrl: null }],
  rewards: [
    { id: `r-${id}`, name: reward, imageUrl: "https://x/r.png", requiredMinutes: 30, watchedMinutes: 0, progress: 0, claimed: false },
  ],
  watchedMinutes: 0,
  url: null,
  connectUrl: null,
});

describe("drops grid", () => {
  it("puts a game's campaigns on one tile and each streamer's own campaign on its own", () => {
    const groups = groupDrops([campaign("a", "Rust"), campaign("b", null), campaign("c", "Rust"), campaign("d", null)]);
    expect(groups.map((g) => [g.name, g.campaigns.map((c) => c.id)])).toEqual([
      ["Rust", ["a", "c"]],
      ["Campaign b", ["b"]],
      ["Campaign d", ["d"]],
    ]);
    expect(groups[1]?.imageUrl).toBe("https://x/r.png");
  });

  it("counts a campaign as started until everything in it is claimed", () => {
    const base = campaign("a", "Rust");
    const withReward = (over: object) => ({ ...base, rewards: base.rewards.map((r) => ({ ...r, ...over })) });
    expect(isStarted(base)).toBe(false);
    expect(isStarted({ ...base, watchedMinutes: 5 })).toBe(true);
    expect(isStarted(withReward({ progress: 1 }))).toBe(true);
    expect(isStarted(withReward({ progress: 1, claimed: true }))).toBe(false);
  });

  it("finds by game, reward, company and channel, without accents or case", () => {
    const [group] = groupDrops([campaign("a", "Pokémon", "Zlatý meč")]);
    for (const query of ["", "pokemon", "MEC", "studio", "streamerone"]) expect(matchesDrops(group!, query)).toBe(true);
    expect(matchesDrops(group!, "rust")).toBe(false);
  });
});
