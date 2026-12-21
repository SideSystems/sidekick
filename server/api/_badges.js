// Shared helpers for the SideKick chat badges endpoint (server/api/badges.js).
// Leading underscore keeps Vercel from serving this file as a route.

export const BADGE_PLATFORMS = new Set(["kick", "twitch"]);
export const BADGE_ROLES = new Set(["dev", "staff", "cm"]);
export const TOGGLEABLE_ROLES = new Set(["dev", "staff", "cm", "partner"]);

const MAX_USER_ID_LEN = 64;
const MAX_TEXT_LEN = 64;

/** Normalizes one `sidekick_badges` row from Supabase into the public API shape, or null if invalid. */
export function normalizeBadgeRow(row) {
  if (!row || typeof row !== "object") return null;
  const platform = typeof row.platform === "string" ? row.platform.trim().toLowerCase() : "";
  const role = typeof row.role === "string" ? row.role.trim().toLowerCase() : "";
  const userId = row.user_id != null ? String(row.user_id).trim() : "";
  if (!BADGE_PLATFORMS.has(platform) || !BADGE_ROLES.has(role)) return null;
  if (!userId || userId.length > MAX_USER_ID_LEN) return null;
  const username = typeof row.username === "string" && row.username.trim() ? row.username.trim().slice(0, MAX_TEXT_LEN) : null;
  const label = typeof row.label === "string" && row.label.trim() ? row.label.trim().slice(0, MAX_TEXT_LEN) : null;
  const hidden = Boolean(row.hidden);
  return { platform, userId, username, role, label, hidden };
}

export function isToggleableRole(value) {
  return typeof value === "string" && TOGGLEABLE_ROLES.has(value);
}

/** Validates an admin grant payload (`PUT /api/badges`). Returns normalized row for Supabase, or null if invalid. */
export function parseAdminBadgeGrant(body) {
  if (!body || typeof body !== "object") return null;
  const platform = typeof body.platform === "string" ? body.platform.trim().toLowerCase() : "";
  const role = typeof body.role === "string" ? body.role.trim().toLowerCase() : "";
  const userId = body.userId != null ? String(body.userId).trim() : "";
  if (!BADGE_PLATFORMS.has(platform) || !BADGE_ROLES.has(role)) return null;
  if (!/^\d{1,32}$/.test(userId)) return null;
  const username = typeof body.username === "string" && body.username.trim() ? body.username.trim().slice(0, MAX_TEXT_LEN) : null;
  const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, MAX_TEXT_LEN) : null;
  return { platform, user_id: userId, username, role, label };
}

/** Validates an admin revoke payload (`DELETE /api/badges`). */
export function parseAdminBadgeRevoke(body) {
  if (!body || typeof body !== "object") return null;
  const platform = typeof body.platform === "string" ? body.platform.trim().toLowerCase() : "";
  const role = typeof body.role === "string" ? body.role.trim().toLowerCase() : "";
  const userId = body.userId != null ? String(body.userId).trim() : "";
  if (!BADGE_PLATFORMS.has(platform) || !BADGE_ROLES.has(role)) return null;
  if (!/^\d{1,32}$/.test(userId)) return null;
  return { platform, userId, role };
}

/** True when PostgREST reports a missing column (e.g. `hidden` before SQL migration ran). */
export function isMissingColumnStatus(status, bodyText) {
  return (
    (status === 400 || status === 500) && typeof bodyText === "string" && (bodyText.includes("42703") || bodyText.includes("PGRST204"))
  );
}

/** Filters and normalizes a list of Supabase badge rows. */
export function normalizeBadgeRows(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    const normalized = normalizeBadgeRow(row);
    if (normalized) out.push(normalized);
  }
  return out;
}

/** True when PostgREST reports that `sidekick_badges` has not been created yet (keeps deploys backwards-compatible). */
export function isMissingTableStatus(status, bodyText) {
  if (status === 404) return true;
  if (status === 400 || status === 500) {
    return typeof bodyText === "string" && (bodyText.includes("PGRST205") || bodyText.includes("42P01"));
  }
  return false;
}
