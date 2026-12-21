import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isMissingColumnStatus,
  isMissingTableStatus,
  isToggleableRole,
  normalizeBadgeRow,
  normalizeBadgeRows,
  parseAdminBadgeGrant,
  parseAdminBadgeRevoke,
} from "../api/_badges.js";

test("normalizeBadgeRow accepts valid kick and twitch rows", () => {
  assert.deepEqual(normalizeBadgeRow({ platform: "Kick", user_id: 12345, username: "NightOwl", role: "DEV", label: null }), {
    platform: "kick",
    userId: "12345",
    username: "NightOwl",
    role: "dev",
    label: null,
    hidden: false,
  });
  assert.deepEqual(
    normalizeBadgeRow({ platform: "twitch", user_id: "999", username: "  mod_cz ", role: "cm", label: "Community Manager", hidden: true }),
    { platform: "twitch", userId: "999", username: "mod_cz", role: "cm", label: "Community Manager", hidden: true },
  );
});

test("isToggleableRole accepts all four SideKick badge roles only", () => {
  assert.equal(isToggleableRole("dev"), true);
  assert.equal(isToggleableRole("staff"), true);
  assert.equal(isToggleableRole("cm"), true);
  assert.equal(isToggleableRole("partner"), true);
  assert.equal(isToggleableRole("admin"), false);
});

test("isMissingColumnStatus detects missing column errors", () => {
  assert.equal(isMissingColumnStatus(400, '{"code":"42703"}'), true);
  assert.equal(isMissingColumnStatus(400, '{"code":"PGRST204"}'), true);
  assert.equal(isMissingColumnStatus(200, ""), false);
});

test("normalizeBadgeRow rejects unknown roles, platforms or empty user_id", () => {
  assert.equal(normalizeBadgeRow({ platform: "youtube", user_id: "1", role: "dev" }), null);
  assert.equal(normalizeBadgeRow({ platform: "kick", user_id: "1", role: "owner" }), null);
  assert.equal(normalizeBadgeRow({ platform: "kick", user_id: "  ", role: "staff" }), null);
  assert.equal(normalizeBadgeRow(null), null);
});

test("normalizeBadgeRows keeps only valid rows", () => {
  const rows = normalizeBadgeRows([
    { platform: "kick", user_id: "1", role: "dev" },
    { platform: "kick", user_id: "", role: "staff" },
    { platform: "twitch", user_id: "42", role: "staff", label: "Support" },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].role, "dev");
  assert.equal(rows[1].label, "Support");
});

test("isMissingTableStatus detects missing Supabase table responses", () => {
  assert.equal(isMissingTableStatus(404, ""), true);
  assert.equal(isMissingTableStatus(400, '{"code":"PGRST205"}'), true);
  assert.equal(isMissingTableStatus(500, 'relation "sidekick_badges" does not exist (42P01)'), true);
  assert.equal(isMissingTableStatus(500, "internal error"), false);
});

test("parseAdminBadgeGrant and parseAdminBadgeRevoke validate admin payloads", () => {
  assert.deepEqual(parseAdminBadgeGrant({ platform: "kick", userId: 41234567, username: "NightOwl", role: "dev", label: "" }), {
    platform: "kick",
    user_id: "41234567",
    username: "NightOwl",
    role: "dev",
    label: null,
  });
  assert.equal(parseAdminBadgeGrant({ platform: "kick", userId: "abc", role: "dev" }), null);
  assert.equal(parseAdminBadgeGrant({ platform: "kick", userId: "41234567", role: "partner" }), null);
  assert.deepEqual(parseAdminBadgeRevoke({ platform: "twitch", userId: "1234", role: "cm" }), {
    platform: "twitch",
    userId: "1234",
    role: "cm",
  });
  assert.equal(parseAdminBadgeRevoke({ platform: "twitch", userId: "bad-id", role: "cm" }), null);
});
