// SideKick Partners: streamers apply from the app, the admin approves. One function for all routes (/api/partners/<route>).
// Every route but `list`, `showcase`, `layout` and `media-file` needs the user's Kick access token (`Authorization: Bearer ...`); the server asks Kick whose it is,
// so nobody can apply for someone else's channel. Admins are the Kick user ids in PARTNER_ADMIN_IDS. See server/README.md.

import {
  HttpError,
  discordAccount,
  discordUser,
  findCode,
  isAdmin,
  isDecision,
  isDiscordId,
  isOAuthCode,
  kickByIds,
  makeCode,
  partnerRow,
  patchPartner,
  readBody,
  requireAdmin,
  requirePartner,
  showcaseFrom,
  supabase,
  verifyKickToken,
} from "../_partners.js";
import { channelsToEdit, dashboard, editorAdd, editorFind, editorRemove, layout, layoutSave } from "../_dashboard.js";
import { media, mediaDecide, mediaFile, mediaPending, mediaRemove } from "../_partnerMedia.js";

const CODE_TTL_MS = 15 * 60_000;
const LANYARD = "https://api.lanyard.rest/v1/users";
const DISCORD_API = "https://discord.com/api";
/** Registered verbatim in the Discord application; the app's loopback listener (src-tauri/src/partners.rs) waits on it. */
const DISCORD_REDIRECT = "http://localhost:51736/discord";

const ROUTES = {
  list: { method: "GET", run: list },
  showcase: { method: "GET", run: showcase },
  me: { method: "GET", run: me },
  apply: { method: "POST", run: apply },
  pending: { method: "GET", run: pending },
  decide: { method: "POST", run: decide },
  "discord-start": { method: "POST", run: discordStart },
  "discord-verify": { method: "POST", run: discordVerify },
  "discord-remove": { method: "POST", run: discordRemove },
  "discord-oauth": { method: "POST", run: discordOAuth },
  "editor-find": { method: "GET", run: editorFind },
  "editor-add": { method: "POST", run: editorAdd },
  "editor-remove": { method: "POST", run: editorRemove },
  layout: { method: "GET", run: layout },
  dashboard: { method: "GET", run: dashboard },
  "layout-save": { method: "POST", run: layoutSave },
  "layout-reset": { method: "POST", run: layoutReset },
  media: { method: "POST", run: media },
  "media-file": { method: "GET", run: mediaFile },
  "media-remove": { method: "POST", run: mediaRemove },
  "media-pending": { method: "GET", run: mediaPending },
  "media-decide": { method: "POST", run: mediaDecide },
};

export default async function handler(req, res) {
  const route = Object.hasOwn(ROUTES, req.query.route) ? ROUTES[req.query.route] : undefined;
  if (!route) return res.status(404).end();
  if (req.method !== route.method) {
    res.setHeader("Allow", route.method);
    return res.status(405).end();
  }
  try {
    const result = await route.run(req, res);
    if (result === undefined) return res.status(204).end();
    if (!res.getHeader("Cache-Control")) res.setHeader("Cache-Control", "no-store");
    if (result?.file) {
      res.setHeader("Content-Type", result.type);
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(result.file);
    }
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpError) return error.body ? res.status(error.status).json(error.body) : res.status(error.status).end();
    console.error("partners", req.query.route, error?.message);
    return res.status(500).end();
  }
}

/** The columns of `list`, newest first: a database that does not have the newer ones yet still answers. */
const LIST_COLUMNS = [
  "kick_user_id,slug,name,discord_id,badge_hidden,spotify_hidden,blerp_hidden,blerp_name",
  "kick_user_id,slug,name,discord_id,badge_hidden",
  "kick_user_id,slug,name,discord_id",
];

async function list(_req, res) {
  let rows;
  for (const [i, columns] of LIST_COLUMNS.entries()) {
    try {
      rows = await (await supabase(`?status=eq.approved&select=${columns}`)).json();
      break;
    } catch (error) {
      if (i === LIST_COLUMNS.length - 1) throw error;
    }
  }
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return rows.map((r) => ({
    kickUserId: r.kick_user_id,
    slug: r.slug,
    name: r.name,
    discordId: r.discord_id,
    badgeHidden: Boolean(r.badge_hidden),
    spotifyHidden: Boolean(r.spotify_hidden),
    blerpHidden: Boolean(r.blerp_hidden),
    blerpName: r.blerp_name ?? null,
  }));
}

/** For the website, so any origin may read it. Kick being down only takes the live part away. */
async function showcase(_req, res) {
  const rows = await (await supabase("?status=eq.approved&select=kick_user_id,slug,name,avatar_url")).json();
  const ids = rows.map((r) => r.kick_user_id);
  const [users, streams] = await Promise.all([
    kickByIds("/users", "id", ids).catch(() => []),
    kickByIds("/users/livestreams", "user_id", ids).catch(() => []),
  ]);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return showcaseFrom(rows, users, streams);
}

async function me(req) {
  const owner = await verifyKickToken(req);
  const [row, editorOf] = await Promise.all([partnerRow(owner.kickUserId, "status,discord_id"), channelsToEdit(owner.kickUserId)]);
  const admin = isAdmin(owner);
  let pendingCount = 0;
  if (admin) {
    const response = await supabase("?status=eq.pending&select=kick_user_id", { headers: { Prefer: "count=exact", Range: "0-0" } });
    pendingCount = Number(response.headers.get("content-range")?.split("/")[1]) || 0;
  }
  return {
    kickUserId: owner.kickUserId,
    // The public list is cached, so a new partner is not in it yet.
    channel: { kickUserId: owner.kickUserId, slug: owner.slug, name: owner.name, avatarUrl: owner.avatarUrl },
    editorOf,
    status: row?.status ?? null,
    discordId: row?.discord_id ?? null,
    isAdmin: admin,
    pendingCount,
    // Public: the app needs it for Sign in with Discord. Null hides that button.
    discordClientId: process.env.DISCORD_CLIENT_ID || null,
  };
}

async function apply(req) {
  const owner = await verifyKickToken(req);
  const row = await partnerRow(owner.kickUserId, "status");
  if (row?.status === "approved") return { status: "approved" };
  // created_at is not sent: the table default sets it on the first application and an upsert keeps it.
  await supabase("?on_conflict=kick_user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      kick_user_id: owner.kickUserId,
      slug: owner.slug,
      name: owner.name,
      avatar_url: owner.avatarUrl,
      status: "pending",
    }),
  });
  return { status: "pending" };
}

async function pending(req) {
  await requireAdmin(req);
  const rows = await (
    await supabase("?status=in.(pending,approved)&select=kick_user_id,slug,name,avatar_url,created_at,status&order=created_at.asc")
  ).json();
  const toRow = (r) => ({ kickUserId: r.kick_user_id, slug: r.slug, name: r.name, avatarUrl: r.avatar_url, createdAt: r.created_at });
  return {
    pending: rows.filter((r) => r.status === "pending").map(toRow),
    approved: rows.filter((r) => r.status === "approved").map(toRow),
  };
}

async function decide(req) {
  await requireAdmin(req);
  const { kickUserId, status } = readBody(req);
  if (!Number.isSafeInteger(kickUserId) || !isDecision(status)) throw new HttpError(400);
  const rows = await patchPartner(kickUserId, { status, decided_at: new Date().toISOString() });
  if (rows.length === 0) throw new HttpError(404);
}

/** Takes a partner's blocks and Blerp name away. The new version makes an open dashboard of theirs answer 409, not bring them back. */
async function layoutReset(req) {
  await requireAdmin(req);
  const { kickUserId } = readBody(req);
  if (!Number.isSafeInteger(kickUserId)) throw new HttpError(400);
  const rows = await patchPartner(kickUserId, { layout: null, layout_at: new Date().toISOString(), layout_by: null, blerp_name: null });
  if (rows.length === 0) throw new HttpError(404);
}

async function discordStart(req) {
  const { owner } = await requirePartner(req);
  const { discordId } = readBody(req);
  if (!isDiscordId(discordId)) throw new HttpError(400, { error: "bad_discord_id" });
  const code = makeCode();
  await patchPartner(owner.kickUserId, {
    discord_code: code,
    discord_code_for: discordId,
    discord_code_expires: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  });
  return { code };
}

async function discordVerify(req) {
  const { owner, row } = await requirePartner(req);
  if (!row.discord_code || !isDiscordId(row.discord_code_for)) throw new HttpError(409, { error: "no_code" });
  if (Date.parse(row.discord_code_expires) < Date.now()) throw new HttpError(409, { error: "code_expired" });
  const response = await fetch(`${LANYARD}/${row.discord_code_for}`);
  if (response.status === 404) throw new HttpError(409, { error: "lanyard_missing" });
  if (!response.ok) throw new HttpError(502);
  const lanyard = await response.json();
  if (findCode(lanyard, row.discord_code) !== "ok") throw new HttpError(409, { error: "code_missing" });
  await patchPartner(owner.kickUserId, {
    discord_id: row.discord_code_for,
    discord_code: null,
    discord_code_for: null,
    discord_code_expires: null,
  });
  return discordUser(lanyard);
}

async function discordRemove(req) {
  const { owner } = await requirePartner(req);
  await patchPartner(owner.kickUserId, { discord_id: null });
}

/**
 * Sign in with Discord: the app sends only the authorization code; the Discord id comes from Discord itself, so nobody can
 * connect an account that isn't theirs. Discord's failures are 409/502/503, never 401, which the app reads as a dead Kick token.
 */
async function discordOAuth(req) {
  const { owner } = await requirePartner(req);
  const { code } = readBody(req);
  if (!isOAuthCode(code)) throw new HttpError(400, { error: "bad_code" });
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new HttpError(503, { error: "discord_not_configured" });
  const token = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: DISCORD_REDIRECT,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (token.status === 400 || token.status === 401) throw new HttpError(409, { error: "discord_code_rejected" });
  if (!token.ok) throw new HttpError(502, { error: "discord_unavailable" });
  const { access_token: accessToken } = await token.json();
  const me = await fetch(`${DISCORD_API}/v10/users/@me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!me.ok) throw new HttpError(502, { error: "discord_unavailable" });
  const account = discordAccount(await me.json());
  if (!account) throw new HttpError(502, { error: "discord_unavailable" });
  await patchPartner(owner.kickUserId, { discord_id: account.id, discord_code: null, discord_code_for: null, discord_code_expires: null });
  return account;
}
