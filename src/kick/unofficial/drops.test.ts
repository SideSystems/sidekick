import { describe, expect, it } from "vitest";
import { mergeCampaignProgress, parseDropCampaigns } from "./drops";

describe("drops parsing and progress merging", () => {
  it("computes reward progress from campaign progress_units when reward.progress is absent or zero", () => {
    const [campaign] = parseDropCampaigns({
      data: [
        {
          id: "camp-1",
          name: "Rust Drops",
          status: "active",
          progress_units: 45,
          rewards: [
            { id: "r-1", name: "30m Skin", required_units: 30, progress: null, claimed: false },
            { id: "r-2", name: "1h Skin", required_units: 60, progress: 0, claimed: false },
            { id: "r-3", name: "2h Skin", required_units: 120, claimed: false },
          ],
        },
      ],
    });

    expect(campaign?.watchedMinutes).toBe(45);
    expect(campaign?.rewards[0]).toMatchObject({ progress: 1, watchedMinutes: 30, claimed: false });
    expect(campaign?.rewards[1]).toMatchObject({ progress: 0.75, watchedMinutes: 45, claimed: false });
    expect(campaign?.rewards[2]).toMatchObject({ progress: 0.375, watchedMinutes: 45, claimed: false });
  });

  it("handles both 0..1 ratios and 0..100 percentages as well as claimed status variants", () => {
    const [campaign] = parseDropCampaigns({
      data: [
        {
          id: 42,
          name: "Event Drops",
          status: "active",
          category: { id: 1, name: "Rust", slug: null },
          rewards: [
            { id: 101, name: "Ratio", required_units: 60, progress: 0.5 },
            { id: 102, name: "Percent", required_units: 120, progress: 25 },
            { id: 103, name: "Claimed by status", required_units: 60, status: "claimed" },
            { id: 104, name: "Reward units", required_units: 100, progress_units: "40" },
          ],
        },
      ],
    });

    expect(campaign?.id).toBe("42");
    expect(campaign?.category).toBeNull();
    expect(campaign?.rewards[0]).toMatchObject({ progress: 0.5, watchedMinutes: 30 });
    expect(campaign?.rewards[1]).toMatchObject({ progress: 0.25, watchedMinutes: 30 });
    expect(campaign?.rewards[2]).toMatchObject({ progress: 1, watchedMinutes: 60, claimed: true });
    expect(campaign?.rewards[3]).toMatchObject({ progress: 0.4, watchedMinutes: 40, claimed: false });
  });

  it("merges user progress into public campaigns while keeping channels and campaign metadata", () => {
    const campaigns = parseDropCampaigns({
      data: [
        {
          id: "camp-1",
          name: "Rust Drops",
          status: "active",
          connect_url: "https://twitch.facepunch.com/",
          channels: [{ slug: "rivercat", user: { username: "RiverCat" } }],
          rewards: [
            { id: "r-1", name: "Crate", required_units: 60 },
            { id: "r-2", name: "Jacket", required_units: 120 },
          ],
        },
      ],
    });
    const progress = parseDropCampaigns({
      data: [
        {
          id: "camp-1",
          name: "Rust Drops",
          status: "active",
          progress_units: 90,
          rewards: [
            { id: "r-1", name: "Crate", required_units: 60, claimed: true },
            { id: "r-2", name: "Jacket", required_units: 120, progress: 0.75, claimed: false },
          ],
        },
      ],
    });

    const merged = mergeCampaignProgress(campaigns, progress);
    expect(merged[0]?.channels).toHaveLength(1);
    expect(merged[0]?.connectUrl).toBe("https://twitch.facepunch.com/");
    expect(merged[0]?.watchedMinutes).toBe(90);
    expect(merged[0]?.rewards[0]).toMatchObject({ progress: 1, watchedMinutes: 60, claimed: true });
    expect(merged[0]?.rewards[1]).toMatchObject({ progress: 0.75, watchedMinutes: 90, claimed: false });
  });

  it("handles null data payloads without crashing", () => {
    expect(parseDropCampaigns({ data: null })).toEqual([]);
  });
});
