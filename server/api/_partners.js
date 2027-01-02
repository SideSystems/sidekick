// Shared code for the SideKick Partners endpoints (server/api/partners/[route].js). The leading underscore keeps Vercel
// from serving this file as a route. The pure functions at the top are tested in server/test/partners.test.js.

import { createHash, randomInt } from "node:crypto";

const DISCORD_ID = /^\d{17,20}$/;
const CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const DECISIONS = new Set(["approved", "rejected", "revoked"]);

/** `PARTNER_ADMIN_IDS` = Kick user ids, comma separated. */
export function parseAdminIds(env) {
  return new Set(
    (env ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s))
      .map(Number),
  );
}

export function isDiscordId(value) {
  return typeof value === "string" && DISCORD_ID.test(value);
}

export function isDecision(value) {
  return DECISIONS.has(value);
}

/** A code the streamer puts into their Discord custom status, e.g. SK-4F2A. */
export function makeCode(random = randomInt) {
  let code = "SK-";
  for (let i = 0; i < 4; i++) code += CODE_CHARS[random(CODE_CHARS.length)];
  return code;
}

/** Whether a Lanyard answer shows the code in the custom status (activity type 4). */
export function findCode(lanyard, code) {
  const activities = lanyard?.data?.activities;
  const found =
    Array.isArray(activities) &&
    activities.some((a) => a?.type === 4 && typeof a.state === "string" && a.state.toUpperCase().includes(code.toUpperCase()));
  return found ? "ok" : "code_missing";
}

/** Name and avatar of the Discord account, to let the streamer confirm it is theirs. */
export function discordUser(lanyard) {
  const user = lanyard?.data?.discord_user ?? {};
  const avatarUrl = user.id && user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : null;
  return { username: user.global_name || user.username || "", avatarUrl };
}

/** The Discord account from Discord's `GET /users/@me` answer (Sign in with Discord), or null. */
export function discordAccount(me) {
  if (!me || !isDiscordId(me.id)) return null;
  const avatarUrl = me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png` : null;
  return { id: me.id, username: me.global_name || me.username || "", avatarUrl };
}

/** Only codes of Discord's shape go to Discord. */
export function isOAuthCode(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(value);
}

/** The token's owner from Kick's `/public/v1/users` and `/public/v1/channels` answers, or null. */
export function ownerFrom(users, channels) {
  const user = users?.data?.[0];
  const channel = channels?.data?.[0];
  const slug = channel?.slug;
  if (!user || typeof user.user_id !== "number" || typeof slug !== "string" || !slug) return null;
  if (channel.broadcaster_user_id !== user.user_id) return null;
  return { kickUserId: user.user_id, name: String(user.name ?? slug), avatarUrl: user.profile_picture || null, slug: slug.toLowerCase() };
}

/** The partners for the website: the live ones first, most watched on top. Without Kick's answers it still has names and pictures. */
export function showcaseFrom(rows, users, streams) {
  const avatars = new Map(users.map((u) => [u.user_id, u.profile_picture]));
  const live = new Map(streams.map((s) => [s.broadcaster_user?.id, s]));
  return rows
    .map((r) => {
      const stream = live.get(r.kick_user_id);
      return {
        slug: r.slug,
        name: r.name,
        avatarUrl: avatars.get(r.kick_user_id) || r.avatar_url || null,
        live: stream ? { viewers: stream.viewer_count ?? 0 } : null,
      };
    })
    .sort((a, b) => (b.live?.viewers ?? -1) - (a.live?.viewers ?? -1));
}

// ---- I/O ----

const KICK_API = "https://api.kick.com/public/v1";
const KICK_INTROSPECT = "https://id.kick.com/oauth/token/introspect";

export class HttpError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const TOKEN_OK_MS = 10 * 60_000;
/** Tokens Kick has confirmed as ours, by hash, with the time to ask again. Kept per warm instance. */
const ownTokens = new Map();

/**
 * Only a token given to SideKick counts: any other site could pass on its visitors' tokens. 401 for a dead token, which makes
 * the app sign in again; 403 for one of another app, where that would not help.
 */
export async function requireOwnToken(auth) {
  const clientId = process.env.KICK_CLIENT_ID;
  if (!clientId) throw new HttpError(500);
  const now = Date.now();
  const key = createHash("sha256").update(auth).digest("base64");
  if (ownTokens.get(key) > now) return;
  const response = await fetch(KICK_INTROSPECT, { method: "POST", headers: { Authorization: auth, Accept: "application/json" } });
  if (response.status === 401) throw new HttpError(401);
  if (!response.ok) throw new HttpError(502);
  const { data } = await response.json();
  if (!data?.active) throw new HttpError(401);
  if (data.client_id !== clientId || data.token_type !== "user") throw new HttpError(403, { error: "other_app" });
  if (ownTokens.size > 5000) ownTokens.clear();
  ownTokens.set(key, now + TOKEN_OK_MS);
}

/** Who the Kick token belongs to. Throws 401 when Kick does not accept it. The token is never logged. */
export async function verifyKickToken(req) {
  const auth = req.headers.authorization ?? "";
  if (!auth.startsWith("Bearer ") || auth.length < 20) throw new HttpError(401);
  await requireOwnToken(auth);
  const get = async (path) => {
    const response = await fetch(`${KICK_API}${path}`, { headers: { Authorization: auth, Accept: "application/json" } });
    if (response.status === 401 || response.status === 403) throw new HttpError(401);
    if (!response.ok) throw new HttpError(502);
    return response.json();
  };
  const users = await get("/users");
  const id = users?.data?.[0]?.user_id;
  if (typeof id !== "number") throw new HttpError(401);
  const channels = await get(`/channels?broadcaster_user_id=${id}`);
  const owner = ownerFrom(users, channels);
  if (!owner) throw new HttpError(400, { error: "no_channel" });
  return owner;
}

// Kept per warm instance, like the public token in token.js.
let appToken = null;

async function kickAppToken() {
  if (appToken && appToken.expiresAt > Date.now() + 120_000) return appToken.value;
  const response = await fetch("https://id.kick.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.KICK_CLIENT_ID ?? "",
      client_secret: process.env.KICK_CLIENT_SECRET ?? "",
    }),
  });
  if (!response.ok) throw new HttpError(502);
  const body = await response.json();
  appToken = { value: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) || 900) * 1000 };
  return appToken.value;
}

/** Public data for many Kick users, e.g. `/users` by `id`. Kick takes at most 50 ids per call. */
export async function kickByIds(path, param, ids) {
  const token = await kickAppToken();
  const batches = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  const answers = await Promise.all(
    batches.map(async (batch) => {
      const query = new URLSearchParams(batch.map((id) => [param, String(id)]));
      const response = await fetch(`${KICK_API}${path}?${query}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new HttpError(502);
      return (await response.json()).data ?? [];
    }),
  );
  return answers.flat();
}

/** A request to Supabase's REST API for the `sidekick_partners` table. */
export async function supabase(query, init = {}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError(500);
  const response = await fetch(`${url}/rest/v1/sidekick_partners${query}`, {
    ...init,
    headers: {
      apikey: key,
      // sb_secret_ keys are not JWTs and go in `apikey` only; the legacy service_role key is a JWT and needs Bearer too.
      ...(key.startsWith("eyJ") && { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!response.ok) throw Object.assign(new HttpError(502), { databaseStatus: response.status });
  return response;
}

/** A partner's row, or null. */
export async function partnerRow(kickUserId, columns = "*") {
  const rows = await (await supabase(`?kick_user_id=eq.${kickUserId}&select=${columns}`)).json();
  return rows[0] ?? null;
}

export const isAdmin = (owner) => parseAdminIds(process.env.PARTNER_ADMIN_IDS).has(owner.kickUserId);

export async function requireAdmin(req) {
  const owner = await verifyKickToken(req);
  if (!isAdmin(owner)) throw new HttpError(403);
  return owner;
}

/** Lets only an approved partner through. */
export async function requirePartner(req) {
  const owner = await verifyKickToken(req);
  const row = await partnerRow(owner.kickUserId);
  if (row?.status !== "approved") throw new HttpError(403);
  return { owner, row };
}

export function patchPartner(kickUserId, values) {
  return supabase(`?kick_user_id=eq.${kickUserId}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  }).then((r) => r.json());
}

export function readBody(req) {
  if (typeof req.body !== "string") return req.body ?? {};
  try {
    return JSON.parse(req.body) ?? {};
  } catch {
    return {};
  }
}
