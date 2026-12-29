// SideKick Supporters: who supports, and what they wear. One function for all routes (/api/supporters/<route>).
// Most routes need the person's Kick access token (`Authorization: Bearer ...`); `checkout` and `portal` also take the shop page's own
// session, which starts at `login`. See server/README.md.

import { randomInt } from "node:crypto";
import DESIGN from "../_design.json" with { type: "json" };
import { isMediaId, loadMedia, mimeOf, readMedia } from "../_media.js";
import { HttpError, parseAdminIds, readBody } from "../_partners.js";
import { randomToken, readToken, sha256, shopUser, signToken } from "../_session.js";
import { openCheckout, planOf, stripeClient } from "../_stripe.js";
import {
  addBackground,
  beat as countTime,
  BOX_MINUTES,
  checkLook,
  db,
  decideBackground,
  findBackground,
  findSupporter,
  isStartPiece,
  kickUser,
  kickUserById,
  openBackgrounds,
  openBox,
  publicList,
  removeBackground,
  reportBackground,
  stateOf,
  supporterFor,
  thanksList,
  twitchUser,
  updateSupporter,
} from "../_supporters.js";

const ROUTES = {
  list: { method: "GET", run: list },
  design: { method: "GET", run: design },
  thanks: { method: "GET", run: thanks },
  me: { method: "GET", run: me },
  look: { method: "POST", run: look },
  choose: { method: "POST", run: choose },
  link: { method: "POST", run: link },
  unlink: { method: "POST", run: unlink },
  beat: { method: "POST", run: beat },
  open: { method: "POST", run: open },
  grant: { method: "POST", run: grant },
  background: { method: "POST", run: background },
  "background-remove": { method: "POST", run: backgroundRemove },
  "background-file": { method: "GET", run: backgroundFile },
  "background-report": { method: "POST", run: backgroundReport },
  "background-pending": { method: "GET", run: backgroundPending },
  "background-decide": { method: "POST", run: backgroundDecide },
  login: { method: "GET", run: login },
  callback: { method: "GET", run: callback },
  session: { method: "POST", run: session },
  checkout: { method: "POST", run: checkout },
  portal: { method: "POST", run: portal },
};

export default async function handler(req, res) {
  const route = Object.hasOwn(ROUTES, req.query.route) ? ROUTES[req.query.route] : undefined;
  if (!route) return res.status(404).end();
  allowShop(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== route.method) {
    res.setHeader("Allow", route.method);
    return res.status(405).end();
  }
  try {
    const result = await route.run(req, res);
    if (result === undefined) return res.status(204).end();
    if (!res.getHeader("Cache-Control")) res.setHeader("Cache-Control", "no-store");
    if (result.redirect) {
      res.setHeader("Location", result.redirect);
      return res.status(302).end();
    }
    if (result.file) {
      res.setHeader("Content-Type", result.type);
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(result.file);
    }
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpError) return error.body ? res.status(error.status).json(error.body) : res.status(error.status).end();
    console.error("supporters", req.query.route, error?.message);
    return res.status(500).end();
  }
}

/** The website. SHOP_ORIGIN replaces it only in a preview deployment, to try the shop from a local copy. */
const shopOrigin = () => process.env.SHOP_ORIGIN || "https://sidekick.side-systems.eu";
const shopUrl = (lang) => `${shopOrigin()}/${lang === "cs" ? "support" : "support-en"}`;

/** Lets the shop page, and no other site, call from a browser. */
function allowShop(req, res) {
  res.setHeader("Vary", "Origin");
  if (req.headers.origin !== shopOrigin()) return;
  res.setHeader("Access-Control-Allow-Origin", shopOrigin());
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST");
  res.setHeader("Access-Control-Max-Age", "3600");
}

const cachePublic = (res) => res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");

/** A stream overlay with a chat of its own: from a browser it may read `list` and `design`, and nothing else. */
const OVERLAY_ORIGIN = "https://botti2k.com";

function allowOverlay(req, res) {
  if (req.headers.origin === OVERLAY_ORIGIN) res.setHeader("Access-Control-Allow-Origin", OVERLAY_ORIGIN);
}

async function list(req, res) {
  allowOverlay(req, res);
  const rows = await publicList();
  cachePublic(res);
  return rows;
}

/** How the hearts and names of `list` are drawn, for other chats such as stream overlays. */
function design(req, res) {
  allowOverlay(req, res);
  cachePublic(res);
  return DESIGN;
}

/** For the website and the app's About page: the people who agreed to be named. */
async function thanks(_req, res) {
  const people = await thanksList();
  cachePublic(res);
  return people;
}

const STRANGER = {
  state: "none",
  activeUntil: null,
  nextPaymentAt: null,
  totalDays: 0,
  since: null,
  owned: [],
  background: null,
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

/** As above; 403 also when the support has ended. */
async function requireActive(req) {
  const supporter = await requireSupporter(req);
  if (supporter.state.activeUntil === null) throw new HttpError(403);
  return supporter;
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
  if (body.look !== undefined) {
    // An app that does not know these leaves them as they are.
    values.look = checkLook({ heart: row.look.heart, nameColor: row.look.nameColor, crop: row.look.crop, ...body.look }, state.owned);
  }
  await updateSupporter(row.id, values);
}

/** The free piece every supporter picks at the start. The database allows only one. */
async function choose(req) {
  const { id } = readBody(req);
  if (!isStartPiece(id)) throw new HttpError(400);
  const { row, state } = await requireActive(req);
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

/** "Still here": the app sends it every five minutes with a stream or chat open. It says nothing about what is watched. */
async function beat(req) {
  const { start = false } = readBody(req);
  const { row, state } = await requireActive(req);
  const minutesToday = await countTime(row, start === true);
  const earned = state.minutesToday < BOX_MINUTES && minutesToday >= BOX_MINUTES;
  return { minutesToday, boxes: state.boxes + Number(earned) };
}

/** The daily box: the server draws, so nobody can choose. */
async function open(req) {
  const { row, state } = await requireActive(req);
  const piece = await openBox(row, state, randomInt);
  return { piece, boxes: state.boxes - Number(piece !== null) };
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

const isAdmin = ({ kickUserId }) => parseAdminIds(process.env.PARTNER_ADMIN_IDS).has(kickUserId);

/** Admins are the same people as for SideKick Partners (PARTNER_ADMIN_IDS). */
async function requireAdmin(req) {
  if (!isAdmin(await kickUser(req))) throw new HttpError(403);
}

/** The person's own background, already made small by the app. Others see it once an admin approves it. */
async function background(req) {
  const media = readMedia(readBody(req).data);
  const { row } = await requireActive(req);
  return { id: await addBackground(row, media) };
}

/** Works after the support ended too: it is the person's own file. */
async function backgroundRemove(req) {
  const { row } = await requireSupporter(req);
  await removeBackground(row);
}

/** The file comes through us, so the storage stays private and no other server learns who looked at a card. */
async function backgroundFile(req, res) {
  const { id } = req.query;
  const found = isMediaId(id) ? await findBackground(id) : null;
  if (found?.status === "approved") {
    // Short, so that one taken down is soon gone.
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  } else {
    if (found?.status !== "pending" || !req.headers.authorization) throw new HttpError(404);
    const user = await kickUser(req);
    if (user.kickUserId !== found.sidekick_supporters.kick_user_id && !isAdmin(user)) throw new HttpError(404);
  }
  return { file: await loadMedia(id), type: mimeOf(id) };
}

/** Anybody signed in to Kick may report what others see. */
async function backgroundReport(req) {
  const { id } = readBody(req);
  const user = await kickUser(req);
  const found = isMediaId(id) ? await findBackground(id) : null;
  if (found?.status !== "approved") throw new HttpError(404);
  await reportBackground(id, user.kickUserId);
}

async function backgroundPending(req) {
  await requireAdmin(req);
  return openBackgrounds();
}

/** `approved` also keeps one that was reported; `removed` takes down one that others see. */
async function backgroundDecide(req) {
  await requireAdmin(req);
  const { id, status } = readBody(req);
  if (!isMediaId(id) || !["approved", "rejected", "removed"].includes(status)) throw new HttpError(400);
  if (!(await decideBackground(id, status))) throw new HttpError(404);
}

/** Days given by hand, by an admin. */
async function grant(req) {
  await requireAdmin(req);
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

/** `lang` from the page: Czech or English. */
function langOf(value = "en") {
  if (value !== "cs" && value !== "en") throw new HttpError(400);
  return value;
}

/** Opens Stripe's payment page. */
async function checkout(req) {
  const { plan: name, amount, lang: rawLang, listed = false, agreed } = readBody(req);
  const lang = langOf(rawLang);
  const plan = planOf(name, amount);
  // Without giving up the 14 days there is no sale: payments are not refunded.
  if (!plan || typeof listed !== "boolean" || agreed !== true) throw new HttpError(400);
  const row = await supporterFor(await shopUser(req));
  // An unticked box is no wish to leave the list: the switch in the app does that.
  if (listed && !row.listed) await updateSupporter(row.id, { listed: true });
  const customer = row.stripe_customer_id ?? (await newCustomer(row));
  return openCheckout({ customer, supporterId: row.id, plan, lang, shopUrl: shopUrl(lang) });
}

/** The key makes two clicks at once end with one customer. */
async function newCustomer(row) {
  const { id } = await stripeClient().customers.create(
    { metadata: { app: "sidekick", supporter_id: String(row.id) } },
    { idempotencyKey: `customer-${row.id}` },
  );
  await updateSupporter(row.id, { stripe_customer_id: id });
  return id;
}

/** Opens Stripe's own page to cancel, change the card or download receipts. */
async function portal(req) {
  const lang = langOf(readBody(req).lang);
  const row = await findSupporter(await shopUser(req));
  if (!row?.stripe_customer_id) throw new HttpError(409, { error: "no_payments" });
  const { url } = await stripeClient().billingPortal.sessions.create({
    customer: row.stripe_customer_id,
    locale: lang,
    return_url: shopUrl(lang),
  });
  return { url };
}

// ---- Sign-in on the shop page ----
// The page keeps a random verifier and sends only its hash. We send the person to Kick, learn who they are, forget the Kick token and
// return a one-minute code that is worthless without the verifier. The page swaps both for a session.

const KICK_OAUTH = "https://id.kick.com/oauth";
const COOKIE = "sk_login";
const LOGIN_MS = 10 * 60_000;
const CODE_MS = 60_000;
const SESSION_MS = 60 * 60_000;

const callbackUrl = (req) => `https://${req.headers.host}/api/supporters/callback`;
const loginCookie = (value, seconds) => `${COOKIE}=${value}; Path=/api/supporters; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

async function login(req, res) {
  const { challenge, next, plan, amount, lang: rawLang } = req.query;
  const lang = langOf(rawLang);
  if (typeof challenge !== "string" || !/^[\w-]{43}$/.test(challenge)) throw new HttpError(400);
  if (next !== "pay" && next !== "portal") throw new HttpError(400);
  if (next === "pay" && !planOf(plan, Number(amount))) throw new HttpError(400);
  const state = randomToken();
  const verifier = randomToken();
  const wish = { next, ...(next === "pay" && { plan }), ...(plan === "custom" && { amount: String(Number(amount)) }) };
  const cookie = signToken({ kind: "login", challenge, state, verifier, lang, wish }, LOGIN_MS);
  res.setHeader("Set-Cookie", loginCookie(cookie, LOGIN_MS / 1000));
  const query = new URLSearchParams({
    response_type: "code",
    client_id: process.env.KICK_CLIENT_ID ?? "",
    redirect_uri: callbackUrl(req),
    scope: "user:read",
    code_challenge: sha256(verifier),
    code_challenge_method: "S256",
    state,
  });
  return { redirect: `${KICK_OAUTH}/authorize?${query}` };
}

async function callback(req, res) {
  const cookie = new RegExp(`(?:^|; )${COOKIE}=([^;]+)`).exec(req.headers.cookie ?? "")?.[1];
  const started = startedLogin(cookie, req.query.state);
  res.setHeader("Set-Cookie", loginCookie("", 0));
  const back = (values) => ({ redirect: `${shopUrl(started.lang)}#${new URLSearchParams({ ...values, ...started.wish })}` });
  if (typeof req.query.code !== "string") return back({ error: "signin" });
  const response = await fetch(`${KICK_OAUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: req.query.code,
      client_id: process.env.KICK_CLIENT_ID ?? "",
      client_secret: process.env.KICK_CLIENT_SECRET ?? "",
      redirect_uri: callbackUrl(req),
      code_verifier: started.verifier,
    }),
  });
  if (!response.ok) return back({ error: "signin" });
  const { access_token: kickToken } = await response.json();
  const user = await kickUser({ headers: { authorization: `Bearer ${kickToken}` } });
  return back({ code: signToken({ kind: "code", challenge: started.challenge, ...user }, CODE_MS) });
}

/** The sign-in this browser started; 400 when the way back belongs to another one. */
function startedLogin(cookie, state) {
  let started;
  try {
    started = readToken(cookie, "login");
  } catch {
    throw new HttpError(400);
  }
  if (typeof state !== "string" || state !== started.state) throw new HttpError(400);
  return started;
}

async function session(req) {
  const { code, verifier } = readBody(req);
  const { challenge, kickUserId, name } = readToken(code, "code");
  if (typeof verifier !== "string" || sha256(verifier) !== challenge) throw new HttpError(401);
  return { token: signToken({ kind: "session", kickUserId, name }, SESSION_MS), name };
}
