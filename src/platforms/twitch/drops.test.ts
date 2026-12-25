import { describe, expect, it } from "vitest";
import { isActiveCampaign } from "@/kick/unofficial/drops";
import { parseTwitchChannelDrops, parseTwitchDropCampaigns, parseTwitchInventory, withTwitchProgress } from "./drops";

const drop = (id: string, minutes: number, name = `Drop ${id}`) => ({
  id,
  name,
  requiredMinutesWatched: minutes,
  benefitEdges: [{ benefit: { name: `Reward ${id}`, imageAssetURL: `https://static-cdn.jtvnw.net/${id}.png` } }],
});

const campaign = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Campaign ${id}`,
  status: "ACTIVE",
  startAt: "2026-12-01T00:00:00Z",
  endAt: "2099-01-01T00:00:00Z",
  detailsURL: "https://example.com/drops",
  accountLinkURL: "https://example.com/link",
  owner: { name: "Studio" },
  game: { id: "7", name: "Game", displayName: null, slug: "game", boxArtURL: "https://static-cdn.jtvnw.net/box.jpg" },
  allow: { channels: null },
  timeBasedDrops: [drop("a", 60)],
  ...over,
});

const stream = (login: string, campaigns: unknown) => ({
  node: { broadcaster: { login, displayName: login.toUpperCase(), profileImageURL: null, channel: { viewerDropCampaigns: campaigns } } },
});
const overview = (...edges: unknown[]) => ({ data: { games: { edges: [{ node: { streams: { edges } } }, { node: { streams: null } }] } } });

describe("Twitch drop campaigns", () => {
  it("lists a campaign once, with every live channel it was found on", () => {
    const list = parseTwitchDropCampaigns(overview(stream("one", [campaign("x")]), stream("two", [campaign("x")])));
    expect(list).toHaveLength(1);
    expect(list[0]?.channels.map((c) => c.slug)).toEqual(["twitch:one", "twitch:two"]);
    expect(list[0]?.category?.slug).toBe("twitch:game");
    expect(isActiveCampaign(list[0]!)).toBe(true);
  });

  it("keeps only rewards earned by watching, shortest first, and drops campaigns without any", () => {
    const mixed = campaign("x", { timeBasedDrops: [drop("long", 120), drop("sub", 0), drop("short", 30)] });
    const subsOnly = campaign("y", { timeBasedDrops: [drop("sub", 0)] });
    const list = parseTwitchDropCampaigns(overview(stream("one", [mixed, subsOnly])));
    expect(list.map((c) => c.id)).toEqual(["x"]);
    expect(list[0]?.rewards.map((r) => r.name)).toEqual(["Reward short", "Reward long"]);
  });

  it("puts games before streamers' own campaigns and skips odd or missing entries", () => {
    const own = campaign("own", { game: null, endAt: "2098-01-01T00:00:00Z", allow: { channels: [{ id: "1" }] } });
    const list = parseTwitchDropCampaigns(
      overview(stream("one", [own, { id: 5 }, null]), stream("two", null), { node: null }, stream("three", [campaign("game")])),
    );
    expect(list.map((c) => [c.id, c.channelCount])).toEqual([
      ["game", null],
      ["own", 1],
    ]);
  });

  it("asks to link an account only for rewards that leave Twitch, and offers only https links", () => {
    const read = (over: Record<string, unknown>) => parseTwitchDropCampaigns(overview(stream("one", [campaign("x", over)])))[0];
    expect(read({})?.connectUrl).toBe("https://example.com/link");
    const badge = { ...drop("a", 15), benefitEdges: [{ benefit: { name: "Badge", imageAssetURL: null, distributionType: "BADGE" } }] };
    expect(read({ timeBasedDrops: [badge] })).toMatchObject({ connectUrl: null });
    expect(read({ detailsURL: "javascript:alert(1)" })?.url).toBeNull();
  });

  it("reads the viewer's progress and puts it into the overview, with started campaigns the overview missed", () => {
    const self = (currentMinutesWatched: number, isClaimed: boolean) => ({ currentMinutesWatched, isClaimed });
    const inventory = parseTwitchInventory({
      dropCampaignsInProgress: [
        campaign("x", {
          timeBasedDrops: [
            { ...drop("a", 60), self: self(15, false) },
            { ...drop("b", 120), self: self(0, true) },
          ],
        }),
        campaign("only-mine", {
          game: { id: "9", name: "Tom's Game: 2", slug: null },
          timeBasedDrops: [{ ...drop("c", 30), self: self(45, false) }],
        }),
      ],
    });
    const overviewList = parseTwitchDropCampaigns(overview(stream("one", [campaign("x"), campaign("y")])));
    const merged = withTwitchProgress(overviewList, inventory);
    expect(merged.map((c) => c.id).sort()).toEqual(["only-mine", "x", "y"]);
    expect(merged.find((c) => c.id === "x")?.rewards[0]).toMatchObject({ watchedMinutes: 15, progress: 0.25, claimed: false });
    expect(inventory[0]?.rewards[1]).toMatchObject({ progress: 1, claimed: true });
    expect(inventory[1]?.rewards[0]).toMatchObject({ watchedMinutes: 30, progress: 1, claimed: false });
    expect(inventory[1]?.category?.slug).toBe("twitch:toms-game-2");
    expect(withTwitchProgress(overviewList, null)).toEqual(overviewList);
    expect(parseTwitchInventory({ dropCampaignsInProgress: null })).toEqual([]);
  });

  it("reads one channel's campaigns, none for a missing channel", () => {
    expect(parseTwitchChannelDrops({ data: { channel: { viewerDropCampaigns: [campaign("x")] } } })).toHaveLength(1);
    expect(parseTwitchChannelDrops({ data: { channel: null } })).toEqual([]);
    expect(() => parseTwitchChannelDrops({ errors: [] })).toThrow();
  });
});
