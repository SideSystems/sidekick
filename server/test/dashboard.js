import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import handler from "../api/partners/[route].js";
import SAMPLE from "../testing/layout-sample.json" with { type: "json" };

// Kick users by id: 42 is the partner, 7 their editor, 9 a stranger, 1 the admin. A token is `token-of-user-<id>-`.
const KICK = {
  1: "admin",
  7: "nightowl",
  9: "stranger",
  42: "Rivercat",
  11: "mossy",
  12: "pixelfox",
  13: "lumen",
  14: "juniper",
  15: "tomato_jam",
};
const user = (id) => ({ user_id: Number(id), name: KICK[id], profile_picture: `https://img.test/${id}.webp` });
const channel = (id) => ({ broadcaster_user_id: Number(id), slug: KICK[id].toLowerCase().replace("_", "-") });

let partners;
let editors;
/** Set by a test to fail a request to the database. */
let broken;

beforeEach(() => {
  partners = [
    {
      kick_user_id: 42,
      slug: "rivercat",
      name: "Rivercat",
      avatar_url: null,
      status: "approved",
      discord_id: null,
      layout: null,
      layout_at: null,
      layout_by: null,
    },
  ];
  editors = [{ partner_id: 42, editor_id: 7, name: "nightowl", slug: "nightowl", avatar_url: null }];
  broken = () => undefined;
});

/** The rows a PostgREST query picks; understands the `eq.`, `is.null` and `in.` the server uses. */
function pick(rows, query) {
  return rows.filter((row) =>
    [...query].every(([name, value]) => {
      if (["select", "on_conflict", "order"].includes(name)) return true;
      if (value === "is.null") return row[name] === null;
      if (value.startsWith("eq.")) return String(row[name]) === value.slice(3);
      throw new Error(`unexpected filter ${name}=${value}`);
    }),
  );
}

function world({ host, path, table, query, method, body, headers }) {
  if (host === "api.kick.com") {
    const own = /token-of-user-(\d+)-/.exec(headers.Authorization)?.[1];
    if (path.endsWith("/users")) return { data: (query.has("id") ? query.getAll("id") : [own]).filter((id) => KICK[id]).map(user) };
    if (query.has("slug"))
      return {
        data: Object.keys(KICK)
          .map(channel)
          .filter((c) => query.getAll("slug").includes(c.slug)),
      };
    return {
      data: query
        .getAll("broadcaster_user_id")
        .filter((id) => KICK[id])
        .map(channel),
    };
  }
  if (path === "/oauth/token") return { access_token: "app", expires_in: 3600 };
  if (host !== "db.test") return undefined;
  const failure = broken({ table, query, method });
  if (failure) return failure;
  if (table === "sidekick_partners") {
    const rows = pick(partners, query);
    if (method === "PATCH") for (const row of rows) Object.assign(row, body);
    return rows;
  }
  const rows = pick(editors, query);
  if (method === "DELETE") {
    editors = editors.filter((e) => !rows.includes(e));
    return new Response(null, { status: 204 });
  }
  if (method === "POST") {
    editors = [...editors.filter((e) => e.partner_id !== body.partner_id || e.editor_id !== body.editor_id), body];
    return new Response(null, { status: 201 });
  }
  return rows.map((e) => ({ ...e, sidekick_partners: partners.find((p) => p.kick_user_id === e.partner_id) }));
}

const POSTS = ["editor-add", "editor-remove", "layout-save", "layout-reset"];
/** Calls a route as a Kick user, or as nobody for `null`. Gives the answer and the requests it made. */
async function as(id, route, data = {}) {
  const post = POSTS.includes(route);
  const call = {
    method: post ? "POST" : "GET",
    route,
    token: id && `token-of-user-${id}-0123456789`,
    ...(post ? { body: data } : { query: data }),
  };
  const { result, seen } = await withFetch(world, () => callRoute(handler, call));
  return { ...result, seen };
}

test("only the partner adds an editor", async () => {
  assert.equal((await as(42, "editor-add", { kickUserId: 7 })).status, 200);
  assert.equal((await as(7, "editor-add", { kickUserId: 9 })).status, 403);
  assert.equal((await as(9, "editor-add", { kickUserId: 9 })).status, 403);
  assert.deepEqual(
    editors.map((e) => e.editor_id),
    [7],
  );
});

test("editor-find gives the user behind a name", async () => {
  const found = { kickUserId: 7, slug: "nightowl", name: "nightowl", avatarUrl: "https://img.test/7.webp" };
  assert.deepEqual((await as(42, "editor-find", { slug: " NightOwl " })).body, found);
  assert.equal((await as(42, "editor-find", { slug: "tomato_jam" })).body.kickUserId, 15, "a name whose address has a dash");
  const nobody = await as(42, "editor-find", { slug: "nobody" });
  assert.deepEqual([nobody.status, nobody.body], [404, { error: "no_user" }]);
  const bad = await as(42, "editor-find", { slug: "a b" });
  assert.equal(bad.status, 400);
  assert.equal(
    bad.seen.some((r) => r.query.has("slug")),
    false,
  );
  assert.equal((await as(7, "editor-find", { slug: "nightowl" })).status, 403);
});

test("an editor is saved as Kick knows them", async () => {
  const { body } = await as(42, "editor-add", { kickUserId: 11, name: "Fake", slug: "fake", avatarUrl: "https://evil.test/x" });
  assert.deepEqual(body, { kickUserId: 11, slug: "mossy", name: "mossy", avatarUrl: "https://img.test/11.webp" });
  assert.deepEqual(editors.at(-1), { partner_id: 42, editor_id: 11, name: "mossy", slug: "mossy", avatar_url: "https://img.test/11.webp" });
  assert.equal((await as(42, "editor-add", { kickUserId: 999 })).status, 404);
});

test("a partner has at most five editors", async () => {
  for (const kickUserId of [11, 12, 13, 14]) assert.equal((await as(42, "editor-add", { kickUserId })).status, 200);
  const sixth = await as(42, "editor-add", { kickUserId: 15 });
  assert.deepEqual([sixth.status, sixth.body], [409, { error: "too_many" }]);
  assert.equal((await as(42, "editor-add", { kickUserId: 7 })).status, 200);
  assert.equal(editors.length, 5);
  assert.equal((await as(42, "editor-add", { kickUserId: 42 })).status, 400);
  assert.equal((await as(42, "editor-add", { kickUserId: "7" })).status, 400);
});

test("an editor may remove only themselves", async () => {
  await as(42, "editor-add", { kickUserId: 11 });
  assert.equal((await as(7, "editor-remove", { partnerId: 42, kickUserId: 11 })).status, 403);
  assert.equal((await as(7, "editor-remove", { partnerId: 42, kickUserId: 7 })).status, 204);
  assert.deepEqual(
    editors.map((e) => e.editor_id),
    [11],
  );
  assert.equal((await as(42, "editor-remove", { partnerId: 42, kickUserId: 11 })).status, 204);
  assert.deepEqual(editors, []);
});

test("me lists the channels the user may edit", async () => {
  const { body } = await as(7, "me");
  assert.equal(body.kickUserId, 7);
  assert.deepEqual(body.editorOf, [{ kickUserId: 42, slug: "rivercat", name: "Rivercat", avatarUrl: null }]);
});

test("a former partner's editors lose access", async () => {
  partners[0].status = "revoked";
  assert.deepEqual((await as(7, "me")).body.editorOf, []);
  assert.equal((await as(42, "editor-add", { kickUserId: 9 })).status, 403);
});

test("me works before the table exists", async () => {
  broken = ({ table }) => (table === "sidekick_partner_editors" ? new Response("{}", { status: 404 }) : undefined);
  const { status, body } = await as(42, "me");
  assert.equal(status, 200);
  assert.deepEqual(body.editorOf, []);
  assert.equal(body.status, "approved");
});

const BARE = { spotifyHidden: false, blerpHidden: false, blerpName: null };
const save = (id, more) => as(id, "layout-save", { partnerId: 42, base: null, layout: SAMPLE, ...BARE, ...more });
const patches = (seen) => seen.filter((r) => r.method === "PATCH");

test("a save from an old version is refused and changes nothing", async () => {
  const first = await save(42);
  assert.equal(first.status, 200);
  const second = await save(7, { layout: { v: 1, blocks: [] }, blerpHidden: true });
  assert.equal(second.status, 409);
  assert.deepEqual(second.body, { error: "changed", at: first.body.at, by: "Rivercat" });
  assert.deepEqual(partners[0].layout, SAMPLE);
  assert.equal(partners[0].blerp_hidden, false);
  assert.equal((await save(7, { base: first.body.at })).status, 200);
});

test("an editor saves for the partner", async () => {
  const { status, body, seen } = await save(7, { spotifyHidden: true, blerpName: "https://blerp.com/x/river_cat" });
  assert.equal(status, 200);
  assert.equal(body.by, "nightowl");
  assert.equal(patches(seen)[0].query.get("kick_user_id"), "eq.42");
  const { layout, layout_by, spotify_hidden, blerp_hidden, blerp_name } = partners[0];
  assert.deepEqual(
    { layout, layout_by, spotify_hidden, blerp_hidden, blerp_name },
    {
      layout: SAMPLE,
      layout_by: "nightowl",
      spotify_hidden: true,
      blerp_hidden: false,
      blerp_name: "river_cat",
    },
  );
});

test("a removed editor and a stranger cannot save", async () => {
  await as(42, "editor-remove", { partnerId: 42, kickUserId: 7 });
  for (const id of [7, 9]) {
    const { status, seen } = await save(id);
    assert.equal(status, 403);
    assert.deepEqual(patches(seen), []);
  }
});

test("a former partner cannot save", async () => {
  partners[0].status = "revoked";
  assert.equal((await save(42)).status, 403);
  assert.equal((await save(7)).status, 403);
});

test("a bad save is refused before the database", async () => {
  const bad = structuredClone(SAMPLE);
  bad.blocks[0].x = -1;
  for (const [more, body] of [
    [{ layout: bad }, { error: "bad_layout", at: "blocks.0" }],
    [{ blerpName: "a b" }, { error: "bad_layout", at: "blerpName" }],
    [{ spotifyHidden: "yes" }, undefined],
    [{ base: "x&status=eq.pending" }, undefined],
    [{ base: undefined }, undefined],
  ]) {
    const answer = await save(42, more);
    assert.equal(answer.status, 400);
    assert.deepEqual(answer.body, body);
    assert.deepEqual(patches(answer.seen), []);
  }
  assert.equal((await save(42, { partnerId: "42" })).status, 400);
});

test("layout is public, without who edited it", async () => {
  const { body: saved } = await save(42);
  const { status, body, headers } = await as(null, "layout", { id: "42" });
  assert.equal(status, 200);
  assert.deepEqual(body, { blocks: SAMPLE.blocks, at: saved.at });
  assert.match(headers["cache-control"], /s-maxage=60/);
  assert.equal((await as(null, "layout", { id: "999" })).body, null);
  for (const id of ["x", "1.5", undefined]) assert.equal((await as(null, "layout", { id })).status, 400);
  partners[0].status = "revoked";
  assert.equal((await as(null, "layout", { id: "42" })).body, null);
});

test("layout is null before the columns exist, but an outage is an error nobody keeps", async () => {
  broken = () => new Response("{}", { status: 400 });
  const early = await as(null, "layout", { id: "42" });
  assert.deepEqual([early.status, early.body], [200, null]);
  broken = () => new Response("{}", { status: 503 });
  const down = await as(null, "layout", { id: "42" });
  assert.equal(down.status, 502);
  assert.equal(down.headers["cache-control"], undefined);
});

test("dashboard hides the editors from an editor", async () => {
  const { body: saved } = await save(7, { blerpName: "river_cat" });
  const own = (await as(42, "dashboard", { id: "42" })).body;
  const editor = { kickUserId: 7, slug: "nightowl", name: "nightowl", avatarUrl: null };
  assert.deepEqual(own, {
    kickUserId: 42,
    slug: "rivercat",
    name: "Rivercat",
    avatarUrl: null,
    layout: SAMPLE,
    at: saved.at,
    by: "nightowl",
    spotifyHidden: false,
    blerpHidden: false,
    blerpName: "river_cat",
    hasDiscord: false,
    editors: [editor],
  });
  const { editors: _, ...rest } = own;
  assert.deepEqual((await as(7, "dashboard", { id: "42" })).body, rest);
  assert.equal((await as(9, "dashboard", { id: "42" })).status, 403);
});

test("only an admin resets", async () => {
  const { body: saved } = await save(42, { blerpName: "river_cat" });
  assert.equal((await as(42, "layout-reset", { kickUserId: 42 })).status, 403);
  await new Promise((done) => setTimeout(done, 2)); // a version is a time in milliseconds
  assert.equal((await as(1, "layout-reset", { kickUserId: 42 })).status, 204);
  const { layout, layout_by, blerp_name } = partners[0];
  assert.deepEqual([layout, layout_by, blerp_name], [null, null, null]);
  assert.equal((await save(42, { base: saved.at })).status, 409);
  assert.equal((await as(1, "layout-reset", { kickUserId: 999 })).status, 404);
});

test("list tells what a partner hides", async () => {
  await save(42, { spotifyHidden: true, blerpHidden: true, blerpName: "river_cat" });
  const [row] = (await as(null, "list")).body;
  assert.deepEqual([row.spotifyHidden, row.blerpHidden, row.blerpName], [true, true, "river_cat"]);
});

test("list still works before the columns exist", async () => {
  broken = ({ query }) => (query.get("select")?.includes("spotify_hidden") ? new Response("{}", { status: 400 }) : undefined);
  const { status, body } = await as(null, "list");
  assert.equal(status, 200);
  assert.deepEqual(body, [
    {
      kickUserId: 42,
      slug: "rivercat",
      name: "Rivercat",
      discordId: null,
      badgeHidden: false,
      spotifyHidden: false,
      blerpHidden: false,
      blerpName: null,
    },
  ]);
});
