// Shared code for the SideKick Partners endpoints (server/api/partners/[route].js). The leading underscore keeps Vercel
// from serving this file as a route. The pure functions at the top are tested in server/test/partners.test.js.

import { randomInt } from "node:crypto";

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

// ---- I/O ----

const KICK_API = "https://api.kick.com/public/v1";

export class HttpError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** Who the Kick token belongs to. Throws 401 when Kick does not accept it. The token is never logged. */
export async function verifyKickToken(req) {
  const auth = req.headers.authorization ?? "";
  if (!auth.startsWith("Bearer ") || auth.length < 20) throw new HttpError(401);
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
  if (!response.ok) throw new HttpError(502);
  return response;
}

export function readBody(req) {
  if (typeof req.body !== "string") return req.body ?? {};
  try {
    return JSON.parse(req.body) ?? {};
  } catch {
    return {};
  }
}
