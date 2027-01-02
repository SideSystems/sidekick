// The partners' routes on http://localhost:4599 over a made-up Kick and database, to try the Streamer Dashboard without touching the live
// ones. Run it with `node server/testing/dashboard-server.js`. Whoever asks says who they are: `Authorization: Bearer token-of-user-42-0123456789`
// is the partner, 7 their editor, 9 a stranger, 1 the admin.

import http from "node:http";
import "./fake.js";
import { resetDb, world } from "./partners-world.js";
import handler from "../api/partners/[route].js";

const PORT = 4599;

resetDb();
const reply = async (input, init = {}) => {
  const url = new URL(input);
  if (url.pathname === "/oauth/token/introspect")
    return Response.json({
      data: { active: true, client_id: process.env.KICK_CLIENT_ID, token_type: "user", exp: Date.now() / 1000 + 3600 },
    });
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
// Nothing of this process reaches the network.
globalThis.fetch = reply;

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
    const query = { ...Object.fromEntries(url.searchParams), route: url.pathname.split("/").at(-1) };
    await handler({ method: req.method, headers: req.headers, query, body: text ? JSON.parse(text) : undefined }, res);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}/api/partners/list`));
