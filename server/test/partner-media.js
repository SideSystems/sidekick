import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import { db, resetDb, world } from "../testing/partners-world.js";
import { mediaType } from "../api/_media.js";
import handler from "../api/partners/[route].js";

beforeEach(resetDb);

const chunk = (type, data = Buffer.alloc(0)) => {
  const bytes = Buffer.alloc(12 + data.length);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4, "latin1");
  data.copy(bytes, 8);
  return bytes;
};
const head = (side) => {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(side, 0);
  data.writeUInt32BE(side, 4);
  return chunk("IHDR", data);
};
const SIGN = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
const png = (side = 128, ...more) => Buffer.concat([SIGN, head(side), ...more, chunk("IDAT", Buffer.alloc(20)), chunk("IEND")]);
/** One segment: its marker, its length and its data. */
const segment = (marker, ...data) => Buffer.from([0xff, marker, 0, data.length + 2, ...data]);
const size = (side) => [8, side >> 8, side & 255, side >> 8, side & 255, 3];
// The comment holds a size that is not the picture's.
const jpg = (side = 1920, marker = 0xc0) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xfe, 0xff, 0xc0, 0, 8, ...size(9999)),
    segment(marker, ...size(side)),
    segment(0xda),
    Buffer.from([0xff, 0xd9]),
  ]);
const JPG = jpg();

const GETS = ["layout", "dashboard", "media-file", "media-pending"];
async function as(id, route, data = {}) {
  const get = GETS.includes(route);
  const call = { method: get ? "GET" : "POST", route, token: id && `token-of-user-${id}-0123456789`, [get ? "query" : "body"]: data };
  return (await withFetch(world, () => callRoute(handler, call))).result;
}
const upload = (id, kind = "icon", bytes = kind === "icon" ? png() : JPG, partnerId = 42) =>
  as(id, "media", { partnerId, kind, data: bytes.toString("base64") });
const save = (layout, base = db.partners[0].layout_at) =>
  as(42, "layout-save", { partnerId: 42, base, layout: { v: 1, blocks: [], ...layout }, spotifyHidden: false, blerpHidden: false });
const link = (icon) => ({ id: "a", type: "link", look: "row", x: 0, y: 0, w: 4, h: 1, label: "Shop", url: "https://example.com", icon });

test("a PNG is known by its whole row of chunks", () => {
  assert.equal(mediaType(png()), "png");
  assert.equal(mediaType(png().subarray(0, -1)), null, "cut");
  assert.equal(mediaType(Buffer.concat([png(), Buffer.from("more")])), null, "something after it");
  assert.equal(mediaType(png(128, chunk("acTL", Buffer.alloc(8)))), null, "moving");
  assert.equal(mediaType(SIGN), null);
});

test("the partner and their editor bring pictures, nobody else", async () => {
  assert.deepEqual([(await upload(42)).status, (await upload(7, "picture")).status, (await upload(9)).status], [200, 200, 403]);
  assert.deepEqual(
    db.media.map((m) => [m.kind, m.status, m.partner_id]),
    [
      ["picture", "pending", 42],
      ["icon", "pending", 42],
    ],
  );
  assert.equal(Object.keys(db.files).length, 2);
});

test("a wrong file is refused", async () => {
  const wrong = [
    ["icon", JPG],
    ["picture", png()],
    ["icon", png(20000)],
    ["picture", jpg(1921)],
    ["picture", jpg(8192, 0xc2)],
    ["picture", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9])],
    ["icon", Buffer.from("<svg onload=alert(1)>")],
  ];
  for (const [kind, bytes] of wrong) assert.deepEqual((await upload(42, kind, bytes)).body, { error: "bad_file" });
  assert.deepEqual((await upload(42, "icon", Buffer.alloc(129 * 1024))).body, { error: "too_large" });
  assert.equal((await upload(42, "constructor", JPG)).status, 400);
  assert.deepEqual(db.files, {});
});

test("twenty of a kind and no more", async () => {
  for (let i = 0; i < 20; i++) assert.equal((await upload(42)).status, 200);
  assert.deepEqual((await upload(42)).body, { error: "too_many" });
  assert.equal((await upload(42, "picture")).status, 200);
});

test("a file whose row was not written does not stay", async () => {
  db.broken = ({ table, method }) =>
    table === "sidekick_partner_media" && method === "POST" ? new Response(null, { status: 500 }) : undefined;
  assert.equal((await upload(42)).status, 502);
  assert.deepEqual(db.files, {});
});

test("until it is approved, only its people and admins get the file", async () => {
  const { id } = (await upload(42)).body;
  const statuses = async () => {
    const seen = [];
    for (const who of [null, 9, 7, 42, 1]) seen.push((await as(who, "media-file", { id })).status);
    return seen;
  };
  assert.deepEqual(await statuses(), [404, 403, 200, 200, 200]);
  await as(1, "media-decide", { id, status: "approved" });
  assert.deepEqual(await statuses(), [200, 200, 200, 200, 200]);
  const file = await as(null, "media-file", { id });
  assert.deepEqual([file.headers["content-type"], file.sent.equals(png())], ["image/png", true]);
  await as(1, "media-decide", { id, status: "rejected" });
  assert.deepEqual(await statuses(), [404, 404, 404, 404, 404]);
  assert.deepEqual(db.files, {});
});

test("only an admin decides and sees what waits", async () => {
  const { id } = (await upload(42)).body;
  assert.equal((await as(42, "media-decide", { id, status: "approved" })).status, 403);
  assert.equal((await as(42, "media-pending")).status, 403);
  const [row] = (await as(1, "media-pending")).body;
  assert.deepEqual([row.id, row.kind, row.status, row.name], [id, "icon", "pending", "Rivercat"]);
  assert.equal((await as(1, "media-decide", { id, status: "removed" })).status, 400);
});

test("an admin sees all the pictures, however few the database gives at once", async () => {
  for (const kind of ["icon", "picture"]) for (let i = 0; i < 4; i++) await upload(42, kind);
  db.most = 3;
  const { body } = await as(1, "media-pending");
  assert.deepEqual(new Set(body.map((m) => m.id)), new Set(db.media.map((m) => m.id)));
  assert.equal(body.length, 8);
});

test("a waiting picture does not reach viewers", async () => {
  const icon = (await upload(42)).body.id;
  const picture = (await upload(42, "picture")).body.id;
  const page = { bgType: "picture", bg: "#102030", picture: `own:${picture}`, dark: 40 };
  const saved = await save({
    blocks: [link(`own:${icon}`), { id: "b", type: "text", look: "plain", x: 0, y: 1, w: 4, h: 1, text: `own:${icon}` }],
    page,
  });
  assert.equal(saved.status, 200);
  const before = (await as(null, "layout", { id: 42 })).body;
  assert.deepEqual(before.page, { bgType: "picture", bg: "#102030", dark: 40 });
  assert.equal("icon" in before.blocks[0], false);
  assert.equal(before.blocks[1].text, `own:${icon}`, "a text is left alone");
  const own = (await as(7, "dashboard", { id: 42 })).body;
  assert.equal(own.layout.blocks[0].icon, `own:${icon}`);
  assert.deepEqual(own.media[0], { ...own.media[0], id: picture, kind: "picture", status: "pending" });
  for (const id of [icon, picture]) await as(1, "media-decide", { id, status: "approved" });
  const after = (await as(null, "layout", { id: 42 })).body;
  assert.deepEqual([after.blocks[0].icon, after.page], [`own:${icon}`, page]);
});

test("only pictures of this partner can be used, each for its own kind", async () => {
  const icon = (await upload(42)).body.id;
  assert.equal((await save({ blocks: [link(`own:${icon}`)] })).status, 200);
  db.media[0].partner_id = 50;
  assert.deepEqual((await save({ blocks: [link(`own:${icon}`)] })).body, { error: "no_picture" });
  db.media[0].partner_id = 42;
  db.media[0].status = "rejected";
  assert.deepEqual((await save({ blocks: [link(`own:${icon}`)] })).body, { error: "no_picture" });
  const wrongKind = { page: { bgType: "picture", bg: "#102030", picture: `own:${icon}` } };
  assert.equal((await save(wrongKind)).body.at, "page.picture");
});

test("the partner's people remove a picture, others do not", async () => {
  const { id } = (await upload(42)).body;
  assert.equal((await as(9, "media-remove", { partnerId: 42, id })).status, 403);
  db.partners.push({ ...db.partners[0], kick_user_id: 9 });
  assert.equal((await as(9, "media-remove", { partnerId: 9, id })).status, 204);
  assert.equal(db.media.length, 1, "of another partner");
  assert.equal((await as(7, "media-remove", { partnerId: 42, id })).status, 204);
  assert.deepEqual([db.media, db.files], [[], {}]);
});
