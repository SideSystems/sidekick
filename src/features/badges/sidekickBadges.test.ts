import { describe, expect, it } from "vitest";
import { resolveOwnSideKickBadges, resolveSideKickBadges, sideKickBadgeLook, type SideKickBadgeEntry } from "./sidekickBadges";

function index(entries: SideKickBadgeEntry[]) {
  const byKey = new Map<string, SideKickBadgeEntry[]>();
  const byUsername = new Map<string, SideKickBadgeEntry[]>();
  for (const e of entries) {
    const k = `${e.platform}:${e.userId.toLowerCase()}`;
    byKey.set(k, [...(byKey.get(k) ?? []), e]);
    if (e.username) {
      const u = `${e.platform}:${e.username.toLowerCase()}`;
      byUsername.set(u, [...(byUsername.get(u) ?? []), e]);
    }
  }
  return { byKey, byUsername };
}

it("draws only a Dev labelled Owner as the owner", () => {
  expect(sideKickBadgeLook({ role: "dev", customLabel: " Owner" })).toBe("owner");
  expect(sideKickBadgeLook({ role: "dev", customLabel: "Backend" })).toBe("dev");
  expect(sideKickBadgeLook({ role: "staff", customLabel: "Owner" })).toBe("staff");
});

describe("resolveSideKickBadges", () => {
  it("orders multiple roles as Dev → Staff → CM → Partner and deduplicates", () => {
    const maps = index([
      { platform: "kick", userId: "7", username: "NightOwl", role: "cm", label: "Community Manager", hidden: false },
      { platform: "kick", userId: "7", username: "NightOwl", role: "dev", label: null, hidden: false },
      { platform: "kick", userId: "7", username: "NightOwl", role: "staff", label: "Lead", hidden: false },
      { platform: "kick", userId: "7", username: "NightOwl", role: "dev", label: "Duplicate", hidden: false },
    ]);
    const badges = resolveSideKickBadges({ platform: "kick", userId: 7, username: "nightowl", ...maps, isPartner: true });
    expect(badges).toEqual([
      { role: "dev", customLabel: null },
      { role: "staff", customLabel: "Lead" },
      { role: "cm", customLabel: "Community Manager" },
      { role: "partner", customLabel: null },
    ]);
  });

  it("isolates Kick and Twitch badges by platform", () => {
    const maps = index([{ platform: "kick", userId: "42", username: "same_name", role: "dev", label: null, hidden: false }]);
    expect(resolveSideKickBadges({ platform: "twitch", userId: 42, username: "same_name", ...maps, isPartner: false })).toEqual([]);
    expect(resolveSideKickBadges({ platform: "kick", userId: 42, username: "same_name", ...maps, isPartner: false })).toEqual([
      { role: "dev", customLabel: null },
    ]);
  });

  it("matches Twitch chatters by username when userId is absent", () => {
    const maps = index([{ platform: "twitch", userId: "999", username: "HelperCZ", role: "cm", label: null, hidden: false }]);
    expect(resolveSideKickBadges({ platform: "twitch", userId: null, username: "helpercz", ...maps, isPartner: false })).toEqual([
      { role: "cm", customLabel: null },
    ]);
  });

  it("omits individually hidden badges in chat while keeping them toggleable in own identity", () => {
    const maps = index([
      { platform: "kick", userId: "7", username: "NightOwl", role: "dev", label: null, hidden: true },
      { platform: "kick", userId: "7", username: "NightOwl", role: "staff", label: null, hidden: false },
    ]);
    expect(
      resolveSideKickBadges({
        platform: "kick",
        userId: 7,
        username: "NightOwl",
        ...maps,
        isPartner: true,
        partnerHidden: false,
        hiddenRoles: ["partner"],
      }),
    ).toEqual([{ role: "staff", customLabel: null }]);

    expect(
      resolveOwnSideKickBadges({
        userId: 7,
        username: "NightOwl",
        ...maps,
        isPartner: true,
        partnerHidden: false,
        hiddenRoles: ["partner"],
      }),
    ).toEqual([
      { role: "dev", customLabel: null, hidden: true },
      { role: "staff", customLabel: null, hidden: false },
      { role: "partner", customLabel: null, hidden: true },
    ]);
  });
});
