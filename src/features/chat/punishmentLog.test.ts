import { describe, expect, it } from "vitest";
import type { BannedUser } from "@/kick/unofficial/modTools";
import { punishmentsOf, type PunishmentEntry } from "./punishmentLog";
import { punishmentRows } from "./UserPunishments";

const entry = (over: Partial<PunishmentEntry>): PunishmentEntry => ({
  slug: "xqc",
  userId: 7,
  kind: "timeout",
  minutes: 10,
  at: 1_000_000,
  ...over,
});

describe("punishmentsOf", () => {
  it("keeps one chatter in one channel, newest first", () => {
    const entries = [entry({ at: 1 }), entry({ at: 3 }), entry({ userId: 8, at: 2 }), entry({ slug: "other", at: 4 })];
    expect(punishmentsOf(entries, "XQC", 7).map((e) => e.at)).toEqual([3, 1]);
  });
});

describe("punishmentRows", () => {
  const ban: BannedUser = {
    id: 7,
    username: "bob",
    bannedBy: "Nova_Mod",
    bannedAt: 1_000_000,
    expiresAt: 1_600_000,
    permanent: false,
    reason: "Spamming links",
  };

  it("puts the ban in force first, with its reason and who gave it", () => {
    const rows = punishmentRows(ban, [entry({ at: 500_000, reason: "Caps" })]);
    expect(rows[0]).toMatchObject({ active: true, kind: "timeout", reason: "Spamming links", by: "Nova_Mod" });
    expect(rows[1]).toMatchObject({ active: false, reason: "Caps" });
  });

  it("drops the local entry that Kick's list already covers", () => {
    const rows = punishmentRows(ban, [entry({ at: 1_010_000, reason: "Spamming links" })]);
    expect(rows).toHaveLength(1);
  });

  it("keeps an unban made right after the ban", () => {
    const rows = punishmentRows(ban, [entry({ kind: "unban", at: 1_010_000 })]);
    expect(rows).toHaveLength(2);
  });

  it("is empty without anything on record", () => {
    expect(punishmentRows(null, [])).toEqual([]);
  });
});
