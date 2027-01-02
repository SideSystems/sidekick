import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import { db, resetDb, world } from "../testing/partners-world.js";
import handler from "../api/partners/[route].js";
import SAMPLE from "../testing/layout-sample.json" with { type: "json" };

beforeEach(resetDb);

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
    db.editors.map((e) => e.editor_id),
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
  assert.deepEqual(db.editors.at(-1), {
    partner_id: 42,
    editor_id: 11,
    name: "mossy",
    slug: "mossy",
    avatar_url: "https://img.test/11.webp",
  });
  assert.equal((await as(42, "editor-add", { kickUserId: 999 })).status, 404);
});

test("a partner has at most five editors", async () => {
  for (const kickUserId of [11, 12, 13, 14]) assert.equal((await as(42, "editor-add", { kickUserId })).status, 200);
  const sixth = await as(42, "editor-add", { kickUserId: 15 });
  assert.deepEqual([sixth.status, sixth.body], [409, { error: "too_many" }]);
  assert.equal((await as(42, "editor-add", { kickUserId: 7 })).status, 200);
  assert.equal(db.editors.length, 5);
  assert.equal((await as(42, "editor-add", { kickUserId: 42 })).status, 400);
  assert.equal((await as(42, "editor-add", { kickUserId: "7" })).status, 400);
});

test("an editor may remove only themselves", async () => {
  await as(42, "editor-add", { kickUserId: 11 });
  assert.equal((await as(7, "editor-remove", { partnerId: 42, kickUserId: 11 })).status, 403);
  assert.equal((await as(7, "editor-remove", { partnerId: 42, kickUserId: 7 })).status, 204);
  assert.deepEqual(
    db.editors.map((e) => e.editor_id),
    [11],
  );
  assert.equal((await as(42, "editor-remove", { partnerId: 42, kickUserId: 11 })).status, 204);
  assert.deepEqual(db.editors, []);
});

test("me lists the channels the user may edit", async () => {
  const { body } = await as(7, "me");
  assert.equal(body.kickUserId, 7);
  assert.deepEqual(body.channel, { kickUserId: 7, slug: "nightowl", name: "nightowl", avatarUrl: "https://img.test/7.webp" });
  assert.deepEqual(body.editorOf, [{ kickUserId: 42, slug: "rivercat", name: "Rivercat", avatarUrl: null }]);
});

test("a former partner's editors lose access", async () => {
  db.partners[0].status = "revoked";
  assert.deepEqual((await as(7, "me")).body.editorOf, []);
  assert.equal((await as(42, "editor-add", { kickUserId: 9 })).status, 403);
});

/** What the database says to the question that joins the partners, and to one about the editors' table alone. */
const refuse = (joined, alone) => {
  db.broken = ({ table, query }) => {
    if (table !== "sidekick_partner_editors") return;
    const status = query.get("select").includes("(") ? joined : alone;
    return status && new Response("{}", { status });
  };
};

test("me works before the table exists", async () => {
  for (const joined of [400, 404]) {
    refuse(joined, 404);
    const { status, body } = await as(42, "me");
    assert.equal(status, 200);
    assert.deepEqual(body.editorOf, []);
    assert.equal(body.status, "approved");
  }
});

test("me says so when the editors cannot be read, so the app keeps what it has", async () => {
  // The last ones: the table is there, and the database refuses the join for another reason, such as an old cache of relationships.
  for (const [joined, alone] of [[503, 503], [400, 503], [400], [404]]) {
    refuse(joined, alone);
    assert.equal((await as(7, "me")).status, 502);
  }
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
  assert.deepEqual(db.partners[0].layout, SAMPLE);
  assert.equal(db.partners[0].blerp_hidden, false);
  assert.equal((await save(7, { base: first.body.at })).status, 200);
});

test("an editor saves for the partner", async () => {
  const { status, body, seen } = await save(7, { spotifyHidden: true, blerpName: "https://blerp.com/x/river_cat" });
  assert.equal(status, 200);
  assert.equal(body.by, "nightowl");
  assert.equal(patches(seen)[0].query.get("kick_user_id"), "eq.42");
  const { layout, layout_by, spotify_hidden, blerp_hidden, blerp_name } = db.partners[0];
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
  db.partners[0].status = "revoked";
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
  assert.deepEqual(body, { ...SAMPLE, at: saved.at });
  assert.match(headers["cache-control"], /s-maxage=60/);
  assert.equal((await as(null, "layout", { id: "999" })).body, null);
  for (const id of ["x", "1.5", undefined]) assert.equal((await as(null, "layout", { id })).status, 400);
  db.partners[0].status = "revoked";
  assert.equal((await as(null, "layout", { id: "42" })).body, null);
});

test("layout is null before the columns exist, but an outage is an error nobody keeps", async () => {
  db.broken = () => new Response("{}", { status: 400 });
  const early = await as(null, "layout", { id: "42" });
  assert.deepEqual([early.status, early.body], [200, null]);
  db.broken = () => new Response("{}", { status: 503 });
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
    media: [],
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
  const { layout, layout_by, blerp_name } = db.partners[0];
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
  db.broken = ({ query }) => (query.get("select")?.includes("spotify_hidden") ? new Response("{}", { status: 400 }) : undefined);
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
