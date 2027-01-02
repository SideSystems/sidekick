import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanBlerpName, cleanLayout } from "../api/_layout.js";
import SAMPLE from "../testing/layout-sample.json" with { type: "json" };

const sample = () => structuredClone(SAMPLE);
const of = (raw, type) => raw.blocks.findIndex((b) => b.type === type);
const badAt = (at) => (e) => {
  assert.equal(e.status, 400, String(e));
  assert.deepEqual(e.body, { error: "bad_layout", at });
  return true;
};
const refuses = (change, at) => {
  const raw = sample();
  change(raw);
  assert.throws(() => cleanLayout(raw), badAt(at));
};
/** Sets a field of the block of `type`, and expects it to be refused there. */
const refusesField = (type, path, value) => {
  const at = `blocks.${of(SAMPLE, type)}.${path}`;
  refuses((raw) => {
    const keys = path.split(".");
    const last = keys.pop();
    keys.reduce((o, k) => o[k], raw.blocks[of(raw, type)])[last] = value;
  }, at);
};
const text = (id, x, y, more) => ({ id, type: "text", look: "plain", x, y, w: 2, h: 1, text: "a", ...more });

test("a valid layout comes back unchanged", () => assert.deepEqual(cleanLayout(sample()), SAMPLE));

test("unknown fields are left out, at every level", () => {
  const raw = { ...sample(), extra: 1 };
  raw.blocks[0].onclick = "x";
  raw.blocks[of(raw, "list")].rows[0].html = "<b>";
  raw.blocks[of(raw, "code")].until.html = "<b>";
  assert.deepEqual(cleanLayout(raw), SAMPLE);
});

test("an empty optional text is left out", () => {
  const raw = sample();
  raw.blocks[of(raw, "team")].title = "";
  assert.equal("title" in cleanLayout(raw).blocks[of(raw, "team")], false);
});

test("refuses what is not a layout", () => {
  for (const raw of [null, [], "x", undefined, { v: 2, blocks: [] }, { v: 1 }]) assert.throws(() => cleanLayout(raw), badAt(""));
  refuses((raw) => (raw.blocks[1] = null), "blocks.1");
  refusesField("text", "type", "hologram");
  refusesField("text", "type", "constructor");
  refusesField("text", "look", "constructor");
});

test("refuses bad places", () => {
  refuses((raw) => (raw.blocks[0].x = -1), "blocks.0");
  refuses((raw) => (raw.blocks[0].x = 0.5), "blocks.0");
  refuses((raw) => (raw.blocks[1].x = 9), "blocks.1");
  const last = SAMPLE.blocks.length - 1;
  refuses((raw) => (raw.blocks[last].y = 26), `blocks.${last}`);
  refuses((raw) => (raw.blocks[0].w = 4), "blocks.0");
  refuses((raw) => (raw.blocks[1].x = 6), "blocks.1");
});

test("refuses too much", () => {
  const many = (n) => ({ v: 1, blocks: Array.from({ length: n }, (_, i) => text(`t${i}`, (i % 6) * 2, Math.floor(i / 6))) });
  assert.equal(cleanLayout(many(24)).blocks.length, 24);
  assert.throws(() => cleanLayout(many(25)), badAt("blocks"));
  refuses((raw) => raw.blocks.push({ ...raw.blocks[0], id: "second", y: 20 }), `blocks.${SAMPLE.blocks.length}`);
  refuses((raw) => (raw.blocks[1].id = raw.blocks[0].id), "blocks.1.id");
  const row = SAMPLE.blocks[of(SAMPLE, "links")].rows[0];
  refusesField("links", "rows", Array(11).fill(row));
  const heavy = many(24);
  for (const [i, b] of heavy.blocks.entries())
    heavy.blocks[i] = {
      ...b,
      type: "list",
      look: "table",
      w: 3,
      h: 2,
      x: (i % 4) * 3,
      y: Math.floor(i / 4) * 2,
      rows: Array(20).fill({ name: "a", value: "ž".repeat(120) }),
    };
  assert.throws(() => cleanLayout(heavy), badAt(""));
});

test("refuses bad links", () => {
  for (const url of ["http://a.cz", "javascript:alert(1)", "https://u:p@a.cz", "nothing", "", 5, `https://a.cz/${"a".repeat(501)}`])
    refusesField("link", "url", url);
  for (const url of [
    "https://discord.com/channels/1",
    "https://discord.gg",
    "https://discord.gg.evil.cz/a",
    "https://evil.cz/discord.gg/a",
    "https://discord.gg/a/b",
  ])
    refusesField("discord", "url", url);
  refusesField("links", "rows.0.url", "https://youtube.com.evil.cz/x");
  refusesField("links", "rows.0.platform", "myspace");
  refusesField("code", "url", "http://a.cz");
});

test("takes both forms of a Discord invite", () => {
  const raw = sample();
  raw.blocks[of(raw, "discord")].url = "https://discord.com/invite/river-cat";
  assert.equal(cleanLayout(raw).blocks[of(raw, "discord")].url, "https://discord.com/invite/river-cat");
});

test("refuses bad texts", () => {
  refusesField("link", "label", "a".repeat(41));
  refusesField("link", "label", " ");
  refusesField("link", "label", "a\u0000b");
  refusesField("link", "label", "a\nb");
  refusesField("link", "label", "a\u202eb");
  refusesField("link", "label", 5);
  refusesField("text", "text", "a\u0000b");
  refusesField("text", "text", undefined);
  refusesField("faq", "rows.0.q", "a\nb");
  refusesField("code", "code", "");
  refusesField("code", "ad", "yes");
});

test("refuses bad times", () => {
  for (const start of ["24:00", "7:00", "18:60", 18]) refusesField("schedule", "rows.0.start", start);
  refusesField("schedule", "rows.0.day", 7);
  refusesField("schedule", "tz", "Mars/Base");
  refusesField("schedule", "pause", "2027-02-30");
  refusesField("code", "until.day", "2027-02-30");
  refusesField("code", "until.tz", "Mars/Base");
  for (const at of ["soon", "2027-02-30T10:00:00Z", "2027-02-03T10:00:00", 5]) refusesField("countdown", "at", at);
});

test("refuses bad icons", () => {
  for (const icon of ["own:1", "lucide:<svg>", "brand:../x", "logo:../x", "logo:", 1]) {
    refusesField("link", "icon", icon);
    refusesField("text", "titleIcon", icon);
  }
});

test("cleanBlerpName takes a name or the whole address", () => {
  for (const raw of ["https://blerp.com/x/river_cat", "blerp.com/x/river_cat/", " river_cat "])
    assert.equal(cleanBlerpName(raw), "river_cat");
  for (const raw of ["", "   ", "https://blerp.com/x/", null, undefined]) assert.equal(cleanBlerpName(raw), null);
  for (const raw of ["https://evil.cz/x/a", "a b", "../login", 5, "a".repeat(51)])
    assert.throws(() => cleanBlerpName(raw), badAt("blerpName"));
});

test("refuses what is not a colour or not in range", () => {
  for (const bad of ["red", "#fff", "#12345g", "#1234567", "url(x)", "#123456;", 5]) {
    refuses((raw) => (raw.theme = { accent: bad }), "theme.accent");
    refuses((raw) => (raw.blocks[0].style = { text: bad }), "blocks.0.style.text");
    refuses((raw) => (raw.blocks[of(raw, "links")].rows[0].color = bad), `blocks.${of(SAMPLE, "links")}.rows.0.color`);
  }
  for (const bad of [101, -1, 1.5, "50"]) refuses((raw) => (raw.chat = { opacity: bad }), "chat.opacity");
  refuses((raw) => (raw.theme = { radius: 29 }), "theme.radius");
  for (const bad of ["image", "constructor", 1]) refuses((raw) => (raw.page = { bgType: bad, bg: "#000000" }), "page.bgType");
  refuses((raw) => (raw.page = { bgType: "none" }), "page.bgType");
  refuses((raw) => (raw.page = "#000000"), "page");
});

test("a background says its colours", () => {
  refuses((raw) => (raw.page = { bgType: "color" }), "page.bg");
  refuses((raw) => (raw.zone = { bgType: "gradient", bg: "#000000" }), "zone.bg2");
});

test("leaves out empty looks and what a part cannot have", () => {
  const clean = cleanLayout({ v: 1, blocks: [], theme: {}, zone: null, page: { accent: "#000000" }, chat: { radius: 3, opacity: 0 } });
  assert.deepEqual(clean, { v: 1, blocks: [], chat: { opacity: 0 } });
});

test("the blocks with data from Kick take only what they offer", () => {
  refusesField("clip", "clip", "https://kick.com/x");
  refusesField("clip", "clip", "clip_../../evil00");
  refusesField("gallery", "sort", "oldest");
  refusesField("gallery", "count", 5);
  refusesField("recordings", "count", "4");
  refusesField("supporters", "source", "money");
  refusesField("supporters", "period", "constructor");
  refusesField("friends", "rows.0.slug", "a/b");
  refusesField("friends", "rows.0.slug", "a".repeat(26));
  refusesField("friends", "liveFirst", 1);
  refusesField("emotes", "source", "");
  refusesField("game", "past", "yes");
});

test("a card takes only colours, a known place and a link that is safe", () => {
  refusesField("card", "bg", "red");
  refusesField("card", "ink", "url(x)");
  refusesField("card", "height", 241);
  refusesField("card", "url", "javascript:alert(1)");
});

test("a block is aligned only to a side it has", () => {
  refusesField("card", "align.x", "top");
  refusesField("card", "align.y", 1);
  refusesField("card", "align", "left");
});
