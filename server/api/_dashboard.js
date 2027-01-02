// The partners' Streamer Dashboard: who may edit a channel's blocks, and the blocks themselves. Served by
// server/api/partners/[route].js. Tested in server/test/dashboard.js.

import { HttpError, kickByIds, partnerRow, readBody, requirePartner, verifyKickToken } from "./_partners.js";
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
    const listed = await (await supabaseFetch(`${EDITORS}?partner_id=eq.${partnerId}&editor_id=eq.${user.kickUserId}&select=editor_id`)).json();
    if (listed.length === 0) throw new HttpError(403);
  }
  return { user, row, isOwner };
}

const toEditor = (r) => ({ kickUserId: r.editor_id, slug: r.slug, name: r.name, avatarUrl: r.avatar_url });

async function editorsOf(partnerId) {
  const query = `partner_id=eq.${partnerId}&select=editor_id,slug,name,avatar_url&order=added_at.asc`;
  return (await (await supabaseFetch(`${EDITORS}?${query}`)).json()).map(toEditor);
}

/** The approved partners whose channel the user may edit. Empty when the list cannot be read, so `me` never fails on it. */
export async function channelsToEdit(userId) {
  try {
    const query = `editor_id=eq.${userId}&select=sidekick_partners(kick_user_id,slug,name,avatar_url,status)`;
    const rows = await (await supabaseFetch(`${EDITORS}?${query}`)).json();
    return rows
      .map((r) => r.sidekick_partners)
      .filter((p) => p?.status === "approved")
      .map((p) => ({ kickUserId: p.kick_user_id, slug: p.slug, name: p.name, avatarUrl: p.avatar_url }));
  } catch {
    return [];
  }
}

async function kickUser(channel) {
  const [user] = channel ? await kickByIds("/users", "id", [channel.broadcaster_user_id]) : [];
  if (!user) throw new HttpError(404, { error: "no_user" });
  return { kickUserId: user.user_id, slug: channel.slug.toLowerCase(), name: user.name, avatarUrl: user.profile_picture || null };
}

export async function editorFind(req) {
  await requirePartner(req);
  const name = String(req.query.slug ?? "").trim().toLowerCase();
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
