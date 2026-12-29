import { test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import { mediaType } from "../api/_media.js";
import handler from "../api/supporters/[route].js";

const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const box = (type, size) => {
  const bytes = Buffer.alloc(size);
  bytes.writeUInt32BE(size);
  bytes.write(type, 4, "latin1");
  return bytes;
};
const MP4 = Buffer.concat([box("ftyp", 24), box("moov", 40), box("mdat", 60)]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from("....webm...........")]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40), Buffer.from([0xff, 0xd9])]);
const ID = "0b9c2d1e-1111-4222-8333-444455556666.mp4";
const OLD = "0b9c2d1e-1111-4222-8333-444455557777.jpg";
const LOOK = {
  palette: "ocean",
  name: "solid",
  ornament: "ring",
  frame: "none",
  background: "own",
  flag: null,
  showDays: true,
  showNumber: false,
  sheen: true,
};
const own = (status, id = ID, age = 1) => ({ id, status, created_at: ago(age) });
const row = (backgrounds = [], extra = {}) => ({
  id: 5,
  kick_user_id: 42,
  kick_name: "NightOwl",
  twitch_user_id: null,
  twitch_login: null,
  on_twitch: false,
  stripe_customer_id: null,
  sub_id: null,
  number: 7,
  look: LOOK,
  accent: false,
  badge_hidden: false,
  listed: false,
  sidekick_payments: [{ kind: "once", days: 365, paid_at: ago(100), payment_intent: null }],
  sidekick_support_grants: [],
  sidekick_looks: [],
  sidekick_box_days: [],
  sidekick_backgrounds: backgrounds,
  ...extra,
});
const ENDED = { sidekick_payments: [{ kind: "once", days: 30, paid_at: ago(100), payment_intent: null }] };

/** `found` answers reads of the backgrounds table, `changed` its updates; storage takes everything. */
function call(options, { rows = [row()], user = 42, found = [], changed = [{ id: ID }], extra = () => undefined } = {}) {
  const answers = (request) => {
    const special = extra(request);
    if (special !== undefined) return special;
    if (request.host === "api.kick.com") return { data: [{ user_id: user, name: "NightOwl" }] };
    if (request.path.startsWith("/storage/")) return request.method === "GET" ? new Response(MP4) : {};
    if (request.table === "sidekick_returns") return [];
    if (request.table === "sidekick_supporters") return rows;
    if (request.table === "sidekick_backgrounds" && request.method === "DELETE") return [];
    if (request.table === "sidekick_backgrounds") return request.method === "GET" ? found : request.method === "PATCH" ? changed : {};
    if (request.table === "sidekick_background_reports") return {};
    return undefined;
  };
  return withFetch(answers, () => callRoute(handler, options));
}
const upload = (bytes, world) => call({ method: "POST", route: "background", body: { data: bytes.toString("base64") } }, world);
const storage = (seen) => seen.filter((r) => r.path.startsWith("/storage/")).map((r) => `${r.method} ${r.path.split("/").at(-1)}`);

test("the type comes from the first bytes and a cut file is refused", () => {
  assert.equal(mediaType(MP4), "mp4");
  assert.equal(mediaType(WEBM), "webm");
  assert.equal(mediaType(JPG), "jpg");
  for (const bad of [
    MP4.subarray(0, 100),
    box("ftyp", 24),
    Buffer.concat([box("ftyp", 24), Buffer.alloc(8), box("moov", 40)]),
    JPG.subarray(0, 40),
    Buffer.from("GIF89a and more"),
    Buffer.from("<svg onload=alert(1)>"),
    Buffer.alloc(0),
  ]) {
    assert.equal(mediaType(bad), null);
  }
});

test("a background is kept under a random name and waits for approval", async () => {
  const { result, seen } = await upload(MP4);
  assert.equal(result.status, 200);
  assert.match(result.body.id, /^[0-9a-f-]{36}\.mp4$/);
  const sent = seen.find((r) => r.path.startsWith("/storage/"));
  assert.equal(sent.path, `/storage/v1/object/sidekick-backgrounds/${result.body.id}`);
  assert.equal(sent.headers["Content-Type"], "video/mp4");
  const saved = seen.find((r) => r.table === "sidekick_backgrounds" && r.method === "POST");
  assert.deepEqual(saved.body, { id: result.body.id, supporter_id: 5 });
});

test("a wrong, broken or too large file is refused before anything is stored", async () => {
  const large = Buffer.concat([box("ftyp", 24), box("moov", 40), box("mdat", 1024 * 1024)]);
  for (const [bytes, error] of [
    [Buffer.from("GIF89a, renamed to mp4"), "bad_file"],
    [MP4.subarray(0, 90), "bad_file"],
    [large, "too_large"],
  ]) {
    const { result, seen } = await upload(bytes);
    assert.deepEqual([result.status, result.body], [400, { error }]);
    assert.deepEqual(storage(seen), []);
  }
  for (const data of [undefined, 5, "not base64!"]) {
    assert.equal((await call({ method: "POST", route: "background", body: { data } })).result.status, 400);
  }
});

test("only people who support now may upload", async () => {
  assert.equal((await upload(MP4, { rows: [] })).result.status, 403);
  assert.equal((await upload(MP4, { rows: [row([], ENDED)] })).result.status, 403);
});

test("a new upload replaces the waiting one and leaves the approved one", async () => {
  // Asked of the database at that moment: another upload may have come meanwhile.
  const extra = (r) => (r.table === "sidekick_backgrounds" && r.method === "DELETE" ? [{ id: ID }] : undefined);
  const { seen, result } = await upload(MP4, { rows: [row([own("approved", OLD, 9)])], extra });
  const { query } = seen.find((r) => r.table === "sidekick_backgrounds" && r.method === "DELETE");
  assert.equal(query.get("status"), "neq.approved");
  assert.equal(query.get("id"), `neq.${result.body.id}`);
  assert.match(query.get("supporter_id"), /^eq\.\d+$/);
  assert.equal(storage(seen).at(-1), `DELETE ${ID}`);
  assert.equal(storage(seen).filter((s) => s.startsWith("DELETE")).length, 1);
});

test("a file whose row cannot be saved is deleted again", async () => {
  const extra = (r) => (r.table === "sidekick_backgrounds" && r.method === "POST" ? new Response("", { status: 500 }) : undefined);
  const { result, seen } = await upload(MP4, { extra });
  assert.equal(result.status, 502);
  assert.match(storage(seen).at(-1), /^DELETE /);
});

test("others see only an approved background", async () => {
  const listed = async (backgrounds, extra) =>
    (await call({ route: "list", token: null }, { rows: [row(backgrounds, extra)] })).result.body[0];
  for (const backgrounds of [[], [own("pending")], [own("rejected")], [own("removed")]]) {
    const seen = await listed(backgrounds);
    assert.deepEqual([seen.ownBackground, seen.look.background], [null, "gradient"]);
    assert.doesNotMatch(JSON.stringify(seen), /mp4/);
  }
  const approved = await listed([own("approved")]);
  assert.deepEqual([approved.ownBackground, approved.look.background], [ID, "own"]);
  assert.equal((await listed([own("approved", OLD, 9), own("pending")])).ownBackground, OLD);
  assert.equal((await listed([own("approved")], { look: { ...LOOK, background: "echo" } })).ownBackground, null);
  assert.equal((await listed([own("approved")], ENDED)).ownBackground, null);
});

test("the owner sees the waiting background and may wear it", async () => {
  const me = async (backgrounds) => (await call({ route: "me" }, { rows: [row(backgrounds)] })).result.body;
  const waiting = await me([own("approved", OLD, 9), own("pending")]);
  assert.deepEqual(waiting.background, { id: ID, status: "pending" });
  assert.ok(waiting.owned.includes("background:own"));
  const refused = await me([own("rejected")]);
  assert.deepEqual(refused.background, { id: null, status: "rejected" });
  assert.ok(!refused.owned.includes("background:own"));
  assert.equal((await me([])).background, null);

  const wear = (backgrounds) => call({ method: "POST", route: "look", body: { look: LOOK } }, { rows: [row(backgrounds)] });
  assert.equal((await wear([own("pending")])).result.status, 204);
  assert.equal((await wear([])).result.status, 403);
});

test("the file is public once approved; before that only its owner and an admin get it", async () => {
  const file = (status, options, user) =>
    call(
      { route: "background-file", query: { id: ID }, ...options },
      { user, found: status ? [{ id: ID, status, sidekick_supporters: { kick_user_id: 42 } }] : [] },
    );
  const open = await file("approved", { token: null });
  assert.equal(open.result.status, 200);
  assert.deepEqual(open.result.sent, MP4);
  assert.equal(open.result.headers["content-type"], "video/mp4");
  assert.equal(open.result.headers["x-content-type-options"], "nosniff");
  assert.match(open.result.headers["cache-control"], /s-maxage=300/);

  const mine = await file("pending", {});
  assert.equal(mine.result.status, 200);
  assert.equal(mine.result.headers["cache-control"], "no-store");
  assert.equal((await file("pending", {}, 1)).result.status, 200);
  assert.equal((await file("pending", {}, 77)).result.status, 404);
  assert.equal((await file("pending", { token: null })).result.status, 404);
  for (const status of ["rejected", "removed", null]) assert.equal((await file(status, {}, 1)).result.status, 404);
  assert.equal((await call({ route: "background-file", query: { id: "../../secret.mp4" } })).result.status, 404);
});

test("only an admin sees what waits, reported ones with their count", async () => {
  assert.equal((await call({ route: "background-pending" })).result.status, 403);
  const person = { kick_user_id: 42, kick_name: "NightOwl" };
  const found = [
    {
      id: OLD,
      status: "approved",
      created_at: ago(3),
      sidekick_supporters: person,
      sidekick_background_reports: [{ reporter: 9 }, { reporter: 10 }],
    },
    { id: ID, status: "pending", created_at: ago(1), sidekick_supporters: person, sidekick_background_reports: [] },
  ];
  const { result } = await call({ route: "background-pending" }, { user: 1, found });
  assert.deepEqual(
    result.body.map(({ id, status, reports, name }) => [id, status, reports, name]),
    [
      [OLD, "approved", 2, "NightOwl"],
      [ID, "pending", 0, "NightOwl"],
    ],
  );
});

test("approving needs an admin and belongs to the file that was looked at", async () => {
  const decide = (status, world, id = ID) => call({ method: "POST", route: "background-decide", body: { id, status } }, world);
  assert.equal((await decide("approved", {})).result.status, 403);
  assert.equal((await decide("hello", { user: 1 })).result.status, 400);
  // Replaced by its owner meanwhile.
  assert.equal((await decide("approved", { user: 1, changed: [] })).result.status, 404);

  const { result, seen } = await decide("approved", {
    user: 1,
    changed: [{ id: ID, supporter_id: 5 }],
    found: [{ id: OLD }],
  });
  assert.equal(result.status, 204);
  const change = seen.find((r) => r.method === "PATCH");
  assert.equal(change.query.get("id"), `eq.${ID}`);
  assert.equal(change.query.get("status"), "in.(pending,approved)");
  assert.equal(change.body.status, "approved");
  assert.deepEqual(storage(seen), [`DELETE ${OLD}`]);
  // Keeping a reported background settles its reports.
  assert.ok(seen.some((r) => r.method === "DELETE" && r.table === "sidekick_background_reports"));
});

test("a rejected or removed background loses its file", async () => {
  for (const status of ["rejected", "removed"]) {
    const { result, seen } = await call(
      { method: "POST", route: "background-decide", body: { id: ID, status } },
      { user: 1, changed: [{ id: ID, supporter_id: 5 }] },
    );
    assert.equal(result.status, 204);
    assert.deepEqual(storage(seen), [`DELETE ${ID}`]);
  }
});

test("the owner can delete the background, after the support ended too", async () => {
  const { result, seen } = await call(
    { method: "POST", route: "background-remove" },
    { rows: [row([own("approved", OLD, 9), own("pending")], ENDED)] },
  );
  assert.equal(result.status, 204);
  assert.deepEqual(storage(seen).sort(), [`DELETE ${ID}`, `DELETE ${OLD}`]);
  assert.equal(seen.find((r) => r.table === "sidekick_supporters" && r.method === "PATCH").body.look.background, "gradient");
});

test("ten reports by one person count once", async () => {
  const report = (world, token) => call({ method: "POST", route: "background-report", body: { id: ID }, token }, world);
  const found = [{ id: ID, status: "approved" }];
  const { result, seen } = await report({ user: 9, found });
  assert.equal(result.status, 204);
  const saved = seen.find((r) => r.table === "sidekick_background_reports");
  assert.deepEqual(saved.body, { background_id: ID, reporter: 9 });
  assert.equal(saved.query.get("on_conflict"), "background_id,reporter");
  assert.match(saved.headers.Prefer, /ignore-duplicates/);
  assert.equal((await report({ user: 9, found: [] })).result.status, 404);
  assert.equal((await report({ found }, null)).result.status, 401);
});
