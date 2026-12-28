// Shared code for the supporter endpoints (server/api/supporters/[route].js). Tested in server/test/supporters.js.

import LOOKS from "./_looks.json" with { type: "json" };
import { HttpError } from "./_partners.js";
import { countBeat, drawPiece } from "./_box.js";
import { DAY_MS, supportState } from "./_support.js";

const KICK_USERS = "https://api.kick.com/public/v1/users";
const TWITCH_VALIDATE = "https://id.twitch.tv/oauth2/validate";
/** Minutes with SideKick in one day that earn its box. */
export const BOX_MINUTES = 60;
const TIER_DAYS = [90, 180, 365, 730];
const SLOTS = ["palette", "name", "ornament", "frame", "background"];
/** Looks that belong to everybody who has supported for so many days. No box holds them. */
const MILESTONES = LOOKS.filter((look) => look.gain.startsWith("milestone:")).map(({ id, gain }) => ({
  id,
  days: Number(gain.split(":")[1]),
}));
const LOOK_BY_ID = new Map(LOOKS.map((look) => [look.id, look]));

const COLUMNS =
  "*,sidekick_payments(kind,days,period_start,period_end,paid_at,payment_intent),sidekick_support_grants(days,created_at)," +
  "sidekick_looks(look_id,source,gained_at),sidekick_box_days(day,minutes,last_beat,opened_at)";
const LIST_COLUMNS =
  "kick_user_id,twitch_login,on_twitch,sub_id,sub_status,sub_period_end,sub_cancels,number,look,accent,badge_hidden," +
  "sidekick_payments(kind,days,period_start,period_end,paid_at,payment_intent),sidekick_support_grants(days,created_at)";

/** A request to Supabase's REST API. A value that must be unique and is taken throws 409, any other failure 502. */
export async function db(table, query = "", init = {}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError(500);
  const response = await fetch(`${url}/rest/v1/${table}${query}`, {
    ...init,
    headers: {
      apikey: key,
      // sb_secret_ keys are not JWTs and go in `apikey` only; the legacy service_role key is a JWT and needs Bearer too.
      ...(key.startsWith("eyJ") && { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!response.ok) throw new HttpError(response.status === 409 ? 409 : 502);
  return response;
}

/** Every row of a table: Supabase answers with at most a thousand at a time. */
async function allRows(table, query) {
  const rows = [];
  for (;;) {
    const page = await (await db(table, `?${query}&limit=1000&offset=${rows.length}`)).json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

async function kickUsers(req, query = "") {
  const auth = req.headers.authorization ?? "";
  if (!auth.startsWith("Bearer ") || auth.length < 20) throw new HttpError(401);
  const response = await fetch(KICK_USERS + query, { headers: { Authorization: auth, Accept: "application/json" } });
  if (response.status === 401 || response.status === 403) throw new HttpError(401);
  if (!response.ok) throw new HttpError(502);
  const user = (await response.json())?.data?.[0];
  return typeof user?.user_id === "number" ? { kickUserId: user.user_id, name: String(user.name ?? "") } : null;
}

/** Who the Kick token belongs to; a channel is not needed. Throws 401 when Kick does not accept it. The token is never logged. */
export async function kickUser(req) {
  const user = await kickUsers(req);
  if (!user) throw new HttpError(401);
  return user;
}

/** Somebody else on Kick, asked for with the token of the person who signed in. */
export async function kickUserById(req, id) {
  const user = await kickUsers(req, `?id=${id}`);
  if (user?.kickUserId !== id) throw new HttpError(404);
  return user;
}

/**
 * Who the Twitch token belongs to. Only a token given to SideKick counts: any other site could pass on its visitors' tokens.
 * Never 401, which the app reads as a dead Kick token.
 */
export async function twitchUser(token) {
  if (typeof token !== "string" || !token) throw new HttpError(400);
  const response = await fetch(TWITCH_VALIDATE, { headers: { Authorization: `OAuth ${token}` } });
  if (response.status === 401) throw new HttpError(403, { error: "twitch_rejected" });
  if (!response.ok) throw new HttpError(502);
  const { client_id: clientId, user_id: twitchUserId, login } = await response.json();
  if (!process.env.TWITCH_CLIENT_ID || clientId !== process.env.TWITCH_CLIENT_ID || !twitchUserId || !login) {
    throw new HttpError(403, { error: "twitch_rejected" });
  }
  return { twitchUserId, login };
}

export function updateSupporter(id, values) {
  return db("sidekick_supporters", `?id=eq.${id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(values),
  });
}

/** The person's row, or null when they never had one. Follows a changed Kick name. */
export async function findSupporter({ kickUserId, name }) {
  const [row] = await (await db("sidekick_supporters", `?kick_user_id=eq.${kickUserId}&select=${COLUMNS}`)).json();
  if (!row) return null;
  if (name && row.kick_name !== name) {
    await updateSupporter(row.id, { kick_name: name });
    row.kick_name = name;
  }
  return row;
}

/** The person's row, created on first use. */
export async function supporterFor(user) {
  const row = await findSupporter(user);
  if (row) return row;
  await db("sidekick_supporters", "?on_conflict=kick_user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ kick_user_id: user.kickUserId, kick_name: user.name }),
  });
  return findSupporter(user);
}

const time = (value) => (value ? Date.parse(value) : null);

/** `returns`: when money went back, by payment intent. */
function supportOf(row, returns, now = Date.now()) {
  return supportState({
    payments: row.sidekick_payments.map((p) => ({
      kind: p.kind,
      days: p.days,
      paidAt: time(p.paid_at),
      periodStart: time(p.period_start),
      periodEnd: time(p.period_end),
      returnedAt: returns.get(p.payment_intent),
    })),
    grants: row.sidekick_support_grants.map((g) => ({ days: g.days, at: time(g.created_at) })),
    sub: row.sub_id ? { status: row.sub_status, periodEnd: time(row.sub_period_end), cancels: row.sub_cancels } : null,
    now,
  });
}

const byIntent = (rows) => new Map(rows.map((r) => [r.payment_intent, time(r.returned_at)]));

/** How long the person supports, with their looks, boxes and minutes today. */
export async function stateOf(row) {
  const now = Date.now();
  const intents = row.sidekick_payments.map((p) => p.payment_intent).filter(Boolean);
  const returns =
    intents.length > 0 ? await allRows("sidekick_returns", `payment_intent=in.(${intents.join(",")})&order=payment_intent`) : [];
  const support = supportOf(row, byIntent(returns), now);
  const today = new Date(now).toISOString().slice(0, 10);
  return {
    ...support,
    owned: [...row.sidekick_looks.map((l) => l.look_id), ...MILESTONES.filter((m) => support.totalDays >= m.days).map((m) => m.id)],
    canChoose: support.activeUntil !== null && !row.sidekick_looks.some((l) => l.source === "start"),
    boxes: row.sidekick_box_days.filter((d) => d.minutes >= BOX_MINUTES && !d.opened_at).length,
    minutesToday: row.sidekick_box_days.find((d) => d.day === today)?.minutes ?? 0,
  };
}

const tierOf = (totalDays) => TIER_DAYS.filter((days) => totalDays >= days).length;

/** What anybody may see about a supporter: nothing about payments. */
export function publicRow(row, state) {
  const past = state.activeUntil === null;
  const look = past ? null : row.look;
  return {
    kickUserId: row.kick_user_id,
    twitchLogin: row.on_twitch ? row.twitch_login : null,
    tier: tierOf(state.totalDays),
    past,
    look,
    accent: !past && row.accent,
    since: new Date(state.since).toISOString().slice(0, 10),
    number: look?.showNumber ? row.number : null,
    // Shown unless turned off: a new supporter has no saved look yet.
    days: look && look.showDays !== false ? state.totalDays : null,
  };
}

/** Everybody's row with the state of their support. `filter` narrows the rows in the database. */
async function rowsWithState(filter = "") {
  const [rows, returned] = await Promise.all([
    allRows("sidekick_supporters", `select=${LIST_COLUMNS}${filter}&order=id`),
    allRows("sidekick_returns", "select=*&order=payment_intent"),
  ]);
  const returns = byIntent(returned);
  return rows.filter((row) => !row.badge_hidden).map((row) => ({ row, state: supportOf(row, returns) }));
}

/** Everybody who supports or once did, except those who hide it. */
export async function publicList() {
  return (await rowsWithState()).filter(({ state }) => state.state !== "none").map(({ row, state }) => publicRow(row, state));
}

const THANKS = 60;

/** People who agreed to be named and support now, the longest support first. */
export async function thanksList() {
  const listed = (await rowsWithState("&listed=is.true"))
    .filter(({ row, state }) => row.listed && state.activeUntil !== null)
    .sort((a, b) => b.state.totalDays - a.state.totalDays);
  const people = listed.slice(0, THANKS).map(({ row, state }) => ({
    name: row.kick_name,
    tier: tierOf(state.totalDays),
    palette: row.look.palette ?? "sidekick",
    nameStyle: row.look.name ?? "gradient",
  }));
  return { total: listed.length, people };
}

/** A clean look of known pieces that are free or in `owned`. Throws 400 for nonsense and 403 for a piece the person does not have. */
export function checkLook(raw, owned) {
  if (typeof raw !== "object" || raw === null) throw new HttpError(400);
  const flag = raw.flag ?? null;
  if (flag !== null && !(typeof flag === "string" && /^[a-z]{2}$/.test(flag))) throw new HttpError(400);
  const look = {};
  for (const slot of SLOTS) {
    const piece = LOOK_BY_ID.get(`${slot}:${raw[slot]}`);
    if (!piece) throw new HttpError(400);
    if (piece.gain !== "basic" && !owned.includes(piece.id)) throw new HttpError(403);
    look[slot] = raw[slot];
  }
  look.flag = flag;
  for (const key of ["showDays", "showNumber", "sheen"]) {
    if (typeof raw[key] !== "boolean") throw new HttpError(400);
    look[key] = raw[key];
  }
  return look;
}

/** Old days that no longer hold a waiting box. */
const KEEP_DAYS = 60;

/** Adds the time since the last beat to today. Returns the minutes today. */
export async function beat(row, start) {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const days = row.sidekick_box_days;
  const known = days.find((d) => d.day === day);
  if (known && known.minutes >= BOX_MINUTES) return known.minutes;
  const last = days.reduce((latest, d) => Math.max(latest, time(d.last_beat) ?? 0), 0) || null;
  const counted = countBeat({ last, now, start });
  const values = { minutes: (known?.minutes ?? 0) + counted.minutes, last_beat: new Date(counted.last).toISOString() };
  if (known) {
    // Written only if no other window or computer counted the same time meanwhile.
    const seen = known.last_beat === null ? "is.null" : `eq.${encodeURIComponent(known.last_beat)}`;
    await db("sidekick_box_days", `?supporter_id=eq.${row.id}&day=eq.${day}&last_beat=${seen}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(values),
    });
    return values.minutes;
  }
  await db("sidekick_box_days", "?on_conflict=supporter_id,day", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ supporter_id: row.id, day, ...values }),
  });
  const old = new Date(now - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10);
  const done = `(opened_at.not.is.null,minutes.lt.${BOX_MINUTES})`;
  await db("sidekick_box_days", `?supporter_id=eq.${row.id}&day=lt.${old}&or=${done}`, { method: "DELETE" });
  return values.minutes;
}

/** Opens one waiting box: the id of the new piece, or null when the person has them all. Throws 409 when no box waits. */
export async function openBox(row, state, random) {
  if (state.boxes === 0) throw new HttpError(409, { error: "no_box" });
  const fromBoxes = row.sidekick_looks.filter((l) => l.source === "box").sort((a, b) => time(b.gained_at) - time(a.gained_at));
  const lastEpic = fromBoxes.findIndex((l) => ["epic", "legendary"].includes(LOOK_BY_ID.get(l.look_id)?.rarity));
  const piece = drawPiece({ pieces: LOOKS, owned: state.owned, sinceEpic: lastEpic === -1 ? fromBoxes.length : lastEpic, random });
  if (!piece) return null;
  // Marks the box and adds the piece together, or neither.
  const response = await db("rpc/sidekick_open_box", "", {
    method: "POST",
    body: JSON.stringify({ p_supporter: row.id, p_look: piece.id }),
  });
  if ((await response.json()) !== true) throw new HttpError(409, { error: "no_box" });
  return piece.id;
}

/** Whether a new supporter may pick this piece for free. */
export function isStartPiece(id) {
  const piece = LOOK_BY_ID.get(id);
  return piece?.rarity === "common" || piece?.rarity === "rare";
}
