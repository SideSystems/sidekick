// SideKick chat badges:
// - GET /api/badges: public list of Dev / Staff / Community Manager badges (including `hidden` so owners can re-enable theirs).
// - POST /api/badges: authenticated with the user's Kick token; lets a user toggle visibility of their own SideKick badge(s)
//   (`dev`, `staff`, `cm` in `sidekick_badges` or `partner` in `sidekick_partners`).
// - PUT /api/badges: admin-only (`PARTNER_ADMIN_IDS`); grants/updates a SideKick badge for a Kick or Twitch user.
// - DELETE /api/badges: admin-only (`PARTNER_ADMIN_IDS`); revokes a SideKick badge from a Kick or Twitch user.

import { HttpError, parseAdminIds, readBody, supabase, verifyKickToken } from "./_partners.js";
import {
  isMissingColumnStatus,
  isMissingTableStatus,
  isToggleableRole,
  normalizeBadgeRows,
  parseAdminBadgeGrant,
  parseAdminBadgeRevoke,
} from "./_badges.js";

async function badgesSupabase(query, init = {}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError(500);
  return fetch(`${url}/rest/v1/sidekick_badges${query}`, {
    ...init,
    headers: {
      apikey: key,
      ...(key.startsWith("eyJ") && { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
      Accept: "application/json",
      ...init.headers,
    },
  });
}

async function requireAdmin(req) {
  const owner = await verifyKickToken(req);
  if (!parseAdminIds(process.env.PARTNER_ADMIN_IDS).has(owner.kickUserId)) throw new HttpError(403);
  return owner;
}

async function handleGet(res) {
  let response = await badgesSupabase("?select=platform,user_id,username,role,label,hidden&order=created_at.asc");
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (isMissingColumnStatus(response.status, text)) {
      response = await badgesSupabase("?select=platform,user_id,username,role,label");
    } else if (isMissingTableStatus(response.status, text)) {
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
      return res.status(200).json([]);
    } else {
      console.error("badges", response.status);
      return res.status(502).end();
    }
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (isMissingTableStatus(response.status, text)) {
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
      return res.status(200).json([]);
    }
    console.error("badges", response.status);
    return res.status(502).end();
  }
  const rows = await response.json();
  res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120");
  return res.status(200).json(normalizeBadgeRows(rows));
}

async function handlePost(req, res) {
  const owner = await verifyKickToken(req);
  const { role, hidden } = readBody(req);
  if (!isToggleableRole(role) || typeof hidden !== "boolean") throw new HttpError(400);

  if (role === "partner") {
    await supabase(`?kick_user_id=eq.${owner.kickUserId}&status=eq.approved`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ badge_hidden: hidden }),
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(204).end();
  }

  const response = await badgesSupabase(`?platform=eq.kick&user_id=eq.${owner.kickUserId}&role=eq.${role}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ hidden }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (isMissingTableStatus(response.status, text) || isMissingColumnStatus(response.status, text)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(204).end();
    }
    throw new HttpError(502);
  }
  res.setHeader("Cache-Control", "no-store");
  return res.status(204).end();
}

async function handlePut(req, res) {
  await requireAdmin(req);
  const row = parseAdminBadgeGrant(readBody(req));
  if (!row) throw new HttpError(400, { error: "bad_badge" });

  const response = await badgesSupabase("?on_conflict=platform,user_id,role", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(row),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (isMissingTableStatus(response.status, text)) {
      throw new HttpError(503, { error: "badges_table_missing" });
    }
    throw new HttpError(502);
  }
  const saved = normalizeBadgeRows(await response.json());
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(saved[0] ?? null);
}

async function handleDelete(req, res) {
  await requireAdmin(req);
  const target = parseAdminBadgeRevoke(readBody(req));
  if (!target) throw new HttpError(400, { error: "bad_badge" });

  const response = await badgesSupabase(`?platform=eq.${target.platform}&user_id=eq.${target.userId}&role=eq.${target.role}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  });
  if (!response.ok) throw new HttpError(502);
  res.setHeader("Cache-Control", "no-store");
  return res.status(204).end();
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET") return await handleGet(res);
    if (req.method === "POST") return await handlePost(req, res);
    if (req.method === "PUT") return await handlePut(req, res);
    if (req.method === "DELETE") return await handleDelete(req, res);
    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).end();
  } catch (error) {
    if (error instanceof HttpError) return error.body ? res.status(error.status).json(error.body) : res.status(error.status).end();
    console.error("badges", req.method, error?.message);
    return res.status(500).end();
  }
}
