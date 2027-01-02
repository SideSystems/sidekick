// The partners' routes on http://localhost:4599 over a made-up Kick and database, to try the Streamer Dashboard without touching the live
// ones. Run it with `node server/testing/dashboard-server.js`. Whoever asks says who they are: `Authorization: Bearer token-of-user-42-0123456789`
// is the partner, 7 their editor, 9 a stranger, 1 the admin. The real app can use it too (SIDEKICK_LOCAL_PARTNERS in src-tauri/.env.local): a real
// Kick token only reads its owner's name and the channels they look up from Kick, and makes them a partner and an admin here. What is saved stays in a file in
// the system's temporary folder.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import "./fake.js";
import { db, resetDb, world } from "./partners-world.js";
import handler from "../api/partners/[route].js";

const PORT = 4599;

const FILE = path.join(os.tmpdir(), "sidekick-dashboard-server.json");
const MADE_UP = /^Bearer token-of-user-\d+-/;

resetDb();
if (fs.existsSync(FILE)) Object.assign(db, JSON.parse(fs.readFileSync(FILE, "utf8")));
const save = () => fs.writeFileSync(FILE, JSON.stringify({ partners: db.partners, editors: db.editors, media: db.media, files: db.files }));

const kick = globalThis.fetch;
/** The real partners from the live server's public list, so the app looks as usual. Only read, and without a token. */
async function addRealPartners() {
  const env = new URL("../../src-tauri/.env.local", import.meta.url);
  const proxy = fs.existsSync(env) && /^KICK_AUTH_PROXY=["']?([^"'\s]+)\/token/m.exec(fs.readFileSync(env, "utf8"))?.[1];
  if (!proxy) return;
  const response = await kick(`${proxy}/partners/list`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  for (const p of await response.json()) {
    const row = { kick_user_id: p.kickUserId, slug: p.slug, name: p.name, discord_id: p.discordId, badge_hidden: p.badgeHidden };
    const known = db.partners.find((old) => old.kick_user_id === p.kickUserId);
    if (known) Object.assign(known, row);
    else db.partners.push({ avatar_url: null, status: "approved", layout: null, layout_at: null, layout_by: null, ...row });
  }
}

/** The last real token, to look up channels with: the real server has one of its own for that. */
let realToken = null;
let realUser = null;

/** Kick's own answer, and its user becomes a partner here. */
async function askKick(url) {
  const response = await kick(url, { headers: { Authorization: realToken, Accept: "application/json" } });
  if (!response.ok) {
    console.log("Kick answered", response.status, "to", url.pathname);
    return response;
  }
  const answer = await response.json();
  const first = answer.data?.[0];
  if (url.pathname.endsWith("/users") && !url.search) {
    realUser = first;
    // Whoever tries the app here can also approve pictures.
    if (first) process.env.PARTNER_ADMIN_IDS = `1,${first.user_id}`;
  }
  const own = url.pathname.endsWith("/channels") && first && first.broadcaster_user_id === realUser?.user_id;
  if (own && !db.partners.some((p) => p.kick_user_id === realUser.user_id)) {
    db.partners.push({
      ...db.partners[0],
      kick_user_id: realUser.user_id,
      slug: first.slug,
      name: realUser.name,
      avatar_url: realUser.profile_picture || null,
      layout: null,
      layout_at: null,
      layout_by: null,
    });
    save();
  }
  return Response.json(answer);
}

const reply = async (input, init = {}) => {
  const url = new URL(input);
  if (url.pathname === "/oauth/token/introspect")
    return Response.json({
      data: { active: true, client_id: process.env.KICK_CLIENT_ID, token_type: "user", exp: Date.now() / 1000 + 3600 },
    });
  if (url.host === "api.kick.com" && realToken && !MADE_UP.test(init.headers?.Authorization)) return askKick(url);
  const answer = world({
    method: init.method ?? "GET",
    host: url.host,
    path: url.pathname,
    table: url.host === "db.test" ? url.pathname.replace("/rest/v1/", "") : null,
    query: url.searchParams,
    headers: init.headers ?? {},
    body: typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init.body,
  });
  return answer instanceof Response ? answer : Response.json(answer);
};
// Nothing but askKick and addRealPartners reaches the network.
globalThis.fetch = reply;
await addRealPartners().catch((error) => console.log("The live list of partners did not load:", error.message));

http
  .createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.method === "OPTIONS") return res.end();
    const url = new URL(req.url, `http://localhost:${PORT}`);
    let text = "";
    for await (const part of req) text += part;
    res.status = (code) => ((res.statusCode = code), res);
    res.json = (value) => res.setHeader("Content-Type", "application/json").end(JSON.stringify(value));
    res.send = (value) => res.end(value);
    const auth = req.headers.authorization;
    if (auth && !MADE_UP.test(auth)) realToken = auth;
    const query = { ...Object.fromEntries(url.searchParams), route: url.pathname.split("/").at(-1) };
    await handler({ method: req.method, headers: req.headers, query, body: text ? JSON.parse(text) : undefined }, res);
    if (req.method !== "GET") save();
    console.log(new Date().toISOString(), req.method, url.pathname, res.statusCode);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}/api/partners/list`));
