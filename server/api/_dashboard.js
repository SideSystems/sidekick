// The partners' Streamer Dashboard: who may edit a channel's blocks, and the blocks themselves. Served by
// server/api/partners/[route].js. Tested in server/test/dashboard.js.

import { cleanBlerpName, cleanLayout, onlyPictures, ownPictures } from "./_layout.js";
import { HttpError, kickByIds, partnerRow, readBody, requirePartner, supabase, verifyKickToken } from "./_partners.js";
import { mediaOf } from "./_partnerMedia.js";
import { supabaseFetch } from "./_supabase.js";

const MAX_EDITORS = 5;
const EDITORS = "rest/v1/sidekick_partner_editors";

const isId = (value) => Number.isSafeInteger(value) && value > 0;

/** The one place that decides who may edit a partner's channel: the partner, or somebody on their list. */
export async function requireEditor(req, partnerId) {
  if (!isId(partnerId)) throw new HttpError(400);
  const user = await verifyKickToken(req);
  const row = await partnerRow(partnerId);
  if (row?.status !== "approved") throw new HttpError(403);
  const isOwner = user.kickUserId === partnerId;
  if (!isOwner) {
    const listed = await (
      await supabaseFetch(`${EDITORS}?partner_id=eq.${partnerId}&editor_id=eq.${user.kickUserId}&select=editor_id`)
    ).json();
    if (listed.length === 0) throw new HttpError(403);
  }
  return { user, row, isOwner };
}

const toEditor = (r) => ({ kickUserId: r.editor_id, slug: r.slug, name: r.name, avatarUrl: r.avatar_url });

async function editorsOf(partnerId) {
  const query = `partner_id=eq.${partnerId}&select=editor_id,slug,name,avatar_url&order=added_at.asc`;
  return (await (await supabaseFetch(`${EDITORS}?${query}`)).json()).map(toEditor);
}

/** The approved partners whose channel the user may edit. An outage is an error, so that the app keeps what it knew. */
export async function channelsToEdit(userId) {
  try {
    const query = `editor_id=eq.${userId}&select=sidekick_partners(kick_user_id,slug,name,avatar_url,status)`;
    const rows = await (await supabaseFetch(`${EDITORS}?${query}`)).json();
    return rows
      .map((r) => r.sidekick_partners)
      .filter((p) => p?.status === "approved")
      .map((p) => ({ kickUserId: p.kick_user_id, slug: p.slug, name: p.name, avatarUrl: p.avatar_url }));
  } catch (error) {
    if (await editorsTableMissing(error)) return [];
    throw error;
  }
}

/** Before sql/partner-dashboard.sql has run. A refused join can have other reasons, so the table is asked for alone: 404 is no table. */
async function editorsTableMissing(error) {
  if (![400, 404].includes(error.databaseStatus)) return false;
  return supabaseFetch(`${EDITORS}?select=editor_id&partner_id=eq.0`).then(
    () => false,
    (alone) => alone.databaseStatus === 404,
  );
}

async function kickUser(channel) {
  const [user] = channel ? await kickByIds("/users", "id", [channel.broadcaster_user_id]) : [];
  if (!user) throw new HttpError(404, { error: "no_user" });
  return { kickUserId: user.user_id, slug: channel.slug.toLowerCase(), name: user.name, avatarUrl: user.profile_picture || null };
}

export async function editorFind(req) {
  await requirePartner(req);
  const name = String(req.query.slug ?? "")
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_-]{1,50}$/.test(name)) throw new HttpError(400);
  // Kick writes the address of `tomato_jam` as `tomato-jam`.
  const slugs = [...new Set([name, name.replaceAll("_", "-")])];
  const channels = await kickByIds("/channels", "slug", slugs);
  return kickUser(channels.find((c) => c.slug.toLowerCase() === name) ?? channels[0]);
}

export async function editorAdd(req) {
  const { owner } = await requirePartner(req);
  const { kickUserId } = readBody(req);
  if (!isId(kickUserId) || kickUserId === owner.kickUserId) throw new HttpError(400);
  const editors = await editorsOf(owner.kickUserId);
  if (editors.length >= MAX_EDITORS && !editors.some((e) => e.kickUserId === kickUserId)) throw new HttpError(409, { error: "too_many" });
  const [channel] = await kickByIds("/channels", "broadcaster_user_id", [kickUserId]);
  const editor = await kickUser(channel);
  await supabaseFetch(`${EDITORS}?on_conflict=partner_id,editor_id`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      partner_id: owner.kickUserId,
      editor_id: kickUserId,
      name: editor.name,
      slug: editor.slug,
      avatar_url: editor.avatarUrl,
    }),
  });
  return editor;
}

/** The partner removes anybody, an editor only themselves. */
export async function editorRemove(req) {
  const user = await verifyKickToken(req);
  const { partnerId, kickUserId } = readBody(req);
  if (!isId(partnerId) || !isId(kickUserId)) throw new HttpError(400);
  if (user.kickUserId !== partnerId && user.kickUserId !== kickUserId) throw new HttpError(403);
  await supabaseFetch(`${EDITORS}?partner_id=eq.${partnerId}&editor_id=eq.${kickUserId}`, { method: "DELETE" });
}

/** The layout as viewers may see it: without pictures no admin has approved. */
async function approvedOnly(partnerId, layout) {
  if (ownPictures(layout).length === 0) return layout;
  const approved = (await mediaOf(partnerId)).filter((m) => m.status === "approved");
  return onlyPictures(layout, new Set(approved.map((m) => m.id)));
}

/** For every viewer: the blocks with their look and their version, or null. Who edited them stays on the dashboard. */
export async function layout(req, res) {
  const id = Number(req.query.id);
  if (!isId(id)) throw new HttpError(400);
  let row;
  try {
    row = await partnerRow(id, "status,layout,layout_at");
  } catch (error) {
    // Before sql/partner-dashboard.sql has run, the database refuses the unknown columns. Anything else is an outage: as an
    // error nobody keeps it, and an open channel keeps its blocks.
    if (error.databaseStatus !== 400) throw error;
  }
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return row?.status === "approved" && row.layout ? { ...(await approvedOnly(id, row.layout)), at: row.layout_at } : null;
}

export async function dashboard(req) {
  const { row, isOwner } = await requireEditor(req, Number(req.query.id));
  return {
    kickUserId: row.kick_user_id,
    slug: row.slug,
    name: row.name,
    avatarUrl: row.avatar_url ?? null,
    layout: row.layout ?? null,
    at: row.layout_at ?? null,
    by: row.layout_by ?? null,
    spotifyHidden: Boolean(row.spotify_hidden),
    blerpHidden: Boolean(row.blerp_hidden),
    blerpName: row.blerp_name ?? null,
    hasDiscord: Boolean(row.discord_id),
    media: await mediaOf(row.kick_user_id),
    ...(isOwner && { editors: await editorsOf(row.kick_user_id) }),
  };
}

const isVersion = (value) => value === null || (typeof value === "string" && /^[\d:.TZ+-]{10,40}$/.test(value));

export async function layoutSave(req) {
  const body = readBody(req);
  const { partnerId, base, spotifyHidden, blerpHidden } = body;
  const { user } = await requireEditor(req, partnerId);
  if (!isVersion(base) || typeof spotifyHidden !== "boolean" || typeof blerpHidden !== "boolean") throw new HttpError(400);
  const layout = cleanLayout(body.layout);
  const used = ownPictures(layout);
  if (used.length > 0) {
    const mine = (await mediaOf(partnerId)).filter((m) => m.status !== "rejected");
    if (!used.every(({ id, kind }) => mine.some((m) => m.id === id && m.kind === kind))) throw new HttpError(400, { error: "no_picture" });
  }
  const values = {
    layout,
    layout_at: new Date().toISOString(),
    layout_by: user.name,
    spotify_hidden: spotifyHidden,
    blerp_hidden: blerpHidden,
    blerp_name: cleanBlerpName(body.blerpName),
  };
  // The version is a filter of the write itself, so of two saves from the same version the database lets only one through.
  const version = base === null ? "is.null" : `eq.${encodeURIComponent(base)}`;
  const response = await supabase(`?kick_user_id=eq.${partnerId}&status=eq.approved&layout_at=${version}&select=layout_at,layout_by`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  const [saved] = await response.json();
  if (saved) return { at: saved.layout_at, by: saved.layout_by };
  const now = await partnerRow(partnerId, "layout_at,layout_by");
  throw new HttpError(409, { error: "changed", at: now?.layout_at ?? null, by: now?.layout_by ?? null });
}
