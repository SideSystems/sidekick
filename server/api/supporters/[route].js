// SideKick Supporters: who supports, and what they wear. One function for all routes (/api/supporters/<route>).
// Every route but `list` needs the person's Kick access token (`Authorization: Bearer ...`). See server/README.md.

import { HttpError, parseAdminIds, readBody } from "../_partners.js";
import {
  checkLook,
  db,
  findSupporter,
  isStartPiece,
  kickUser,
  kickUserById,
  publicList,
  stateOf,
  supporterFor,
  twitchUser,
  updateSupporter,
} from "../_supporters.js";

const ROUTES = {
  list: { method: "GET", run: list },
  me: { method: "GET", run: me },
  look: { method: "POST", run: look },
  choose: { method: "POST", run: choose },
  link: { method: "POST", run: link },
  unlink: { method: "POST", run: unlink },
  grant: { method: "POST", run: grant },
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
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpError) return error.body ? res.status(error.status).json(error.body) : res.status(error.status).end();
    console.error("supporters", req.query.route, error?.message);
    return res.status(500).end();
  }
}

async function list(_req, res) {
  const rows = await publicList();
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return rows;
}

const STRANGER = {
  state: "none",
  activeUntil: null,
  nextPaymentAt: null,
  totalDays: 0,
  since: null,
  owned: [],
  canChoose: false,
  boxes: 0,
  minutesToday: 0,
  number: null,
  look: null,
  accent: false,
  badgeHidden: false,
  listed: false,
  onTwitch: false,
  twitchLogin: null,
};

async function me(req) {
  const row = await findSupporter(await kickUser(req));
  if (!row) return STRANGER;
  return {
    ...(await stateOf(row)),
    number: row.number,
    look: row.look,
    accent: row.accent,
    badgeHidden: row.badge_hidden,
    listed: row.listed,
    onTwitch: row.on_twitch,
    twitchLogin: row.twitch_login,
  };
}

/** The person's row and state; 403 for somebody who never supported. */
async function requireSupporter(req) {
  const row = await findSupporter(await kickUser(req));
  if (!row) throw new HttpError(403);
  return { row, state: await stateOf(row) };
}

const SWITCHES = { accent: "accent", badgeHidden: "badge_hidden", listed: "listed", onTwitch: "on_twitch" };

/** Saves the look and the switches; only what is sent changes. Hiding works without active support too. */
async function look(req) {
  const body = readBody(req);
  const values = {};
  for (const [key, column] of Object.entries(SWITCHES)) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") throw new HttpError(400);
    values[column] = body[key];
  }
  if (body.look === undefined && Object.keys(values).length === 0) throw new HttpError(400);
  const { row, state } = await requireSupporter(req);
  if (body.look !== undefined || values.accent) {
    if (state.activeUntil === null) throw new HttpError(403);
  }
  if (body.look !== undefined) values.look = checkLook(body.look, state.owned);
  await updateSupporter(row.id, values);
}

/** The free piece every supporter picks at the start. The database allows only one. */
async function choose(req) {
  const { id } = readBody(req);
  if (!isStartPiece(id)) throw new HttpError(400);
  const { row, state } = await requireSupporter(req);
  if (state.activeUntil === null) throw new HttpError(403);
  if (state.owned.includes(id)) throw new HttpError(409, { error: "owned" });
  try {
    await db("sidekick_looks", "", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ supporter_id: row.id, look_id: id, source: "start" }),
    });
  } catch (error) {
    if (error instanceof HttpError && error.status === 409) throw new HttpError(409, { error: "chosen" });
    throw error;
  }
}

async function link(req) {
  const user = await kickUser(req);
  const { twitchUserId, login } = await twitchUser(readBody(req).twitchToken);
  const row = await supporterFor(user);
  try {
    await updateSupporter(row.id, { twitch_user_id: twitchUserId, twitch_login: login, on_twitch: true });
  } catch (error) {
    if (error instanceof HttpError && error.status === 409) throw new HttpError(409, { error: "twitch_taken" });
    throw error;
  }
  return { login };
}

async function unlink(req) {
  const row = await findSupporter(await kickUser(req));
  if (row) await updateSupporter(row.id, { twitch_user_id: null, twitch_login: null, on_twitch: false });
}

/** Days given by hand, by an admin (PARTNER_ADMIN_IDS). */
async function grant(req) {
  const admin = await kickUser(req);
  if (!parseAdminIds(process.env.PARTNER_ADMIN_IDS).has(admin.kickUserId)) throw new HttpError(403);
  const { kickUserId, days, note = null } = readBody(req);
  if (!Number.isSafeInteger(kickUserId) || !Number.isInteger(days) || days < 1 || days > 3650) throw new HttpError(400);
  if (note !== null && (typeof note !== "string" || note.length > 200)) throw new HttpError(400);
  const row = await supporterFor(await kickUserById(req, kickUserId));
  await db("sidekick_support_grants", "", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ supporter_id: row.id, days, note }),
  });
}
