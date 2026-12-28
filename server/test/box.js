import { test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import { countBeat, drawPiece } from "../api/_box.js";
import LOOKS from "../api/_looks.json" with { type: "json" };
import handler from "../api/supporters/[route].js";

const MINUTE = 60_000;
const DAY = 86_400_000;
const NOON = Date.UTC(2027, 0, 10, 12);
const gap = (minutes, start = false) => countBeat({ last: NOON - minutes * MINUTE, now: NOON, start }).minutes;

test("a beat adds the time since the last one, six minutes at most", () => {
  assert.deepEqual(
    [5, 6, 7, 600].map((m) => gap(m)),
    [5, 6, 6, 6],
  );
  assert.equal(countBeat({ last: null, now: NOON, start: false }).minutes, 0);
});

test("a new stretch does not claim the time before it", () => {
  assert.equal(gap(600, true), 0);
  assert.equal(countBeat({ last: NOON - 600 * MINUTE, now: NOON, start: true }).last, NOON);
  // Another window or computer was counting until now, so nothing was missed.
  assert.equal(gap(3, true), 3);
});

test("two devices beating together count the time once", () => {
  let last = null;
  let minutes = 0;
  for (let t = 0; t <= 60; t += 1) {
    if (t % 5 !== 0 && t % 5 !== 2) continue;
    const beat = countBeat({ last, now: NOON + t * MINUTE, start: t < 5 });
    last = beat.last;
    minutes += beat.minutes;
  }
  assert.equal(minutes, 60);
});

test("seconds lost by a late beat come back with the next one", () => {
  let last = NOON;
  let minutes = 0;
  for (let i = 1; i <= 12; i += 1) {
    const beat = countBeat({ last, now: NOON + i * 5 * MINUTE + (i % 2 ? -400 : 400), start: false });
    last = beat.last;
    minutes += beat.minutes;
  }
  assert.equal(minutes, 60);
});

test("after midnight UTC only the time since midnight counts", () => {
  const midnight = Date.UTC(2027, 0, 11);
  assert.equal(countBeat({ last: midnight - 3 * MINUTE, now: midnight + 2 * MINUTE, start: false }).minutes, 2);
  assert.equal(countBeat({ last: midnight - 8 * MINUTE, now: midnight + 1 * MINUTE, start: false }).minutes, 1);
});

const pieces = [
  { id: "name:c", rarity: "common" },
  { id: "name:c2", rarity: "common" },
  { id: "name:r", rarity: "rare" },
  { id: "name:e", rarity: "epic" },
  { id: "name:l", rarity: "legendary" },
  { id: "name:basic", rarity: null },
];
/** The first roll is the rarity, the next one the piece. */
const rolls =
  (...values) =>
  () =>
    values.shift() ?? 0;
const draw = (roll, { owned = [], sinceEpic = 0 } = {}) => drawPiece({ pieces, owned, sinceEpic, random: rolls(roll) })?.rarity ?? null;

test("the chances are 60, 27, 10 and 3 in a hundred", () => {
  const expected = ["common", "common", "rare", "rare", "epic", "epic", "legendary", "legendary"];
  assert.deepEqual(
    [0, 59, 60, 86, 87, 96, 97, 99].map((roll) => draw(roll)),
    expected,
  );
});

test("a piece the person has never comes again", () => {
  assert.equal(drawPiece({ pieces, owned: ["name:c"], sinceEpic: 0, random: rolls(0, 0) }).id, "name:c2");
  assert.equal(drawPiece({ pieces, owned: pieces.map((p) => p.id), sinceEpic: 0, random: rolls(0) }), null);
});

test("with a rarity collected the next lower one comes, then the next higher", () => {
  assert.equal(draw(87, { owned: ["name:e"] }), "rare");
  assert.equal(draw(87, { owned: ["name:e", "name:r", "name:c", "name:c2"] }), "legendary");
  assert.equal(draw(0, { owned: ["name:c", "name:c2"] }), "rare");
});

test("the tenth box without an epic or better gives one", () => {
  assert.equal(draw(0, { sinceEpic: 8 }), "common");
  assert.equal(draw(0, { sinceEpic: 9 }), "epic");
  assert.equal(draw(99, { sinceEpic: 9 }), "legendary");
  assert.equal(draw(0, { sinceEpic: 9, owned: ["name:e"] }), "legendary");
});

const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const row = (extra) => ({
  id: 5,
  kick_user_id: 42,
  kick_name: "NightOwl",
  sub_id: null,
  number: 7,
  look: {},
  sidekick_payments: [{ kind: "once", days: 365, paid_at: ago(100), payment_intent: null }],
  sidekick_support_grants: [],
  sidekick_looks: [],
  sidekick_box_days: [],
  sidekick_backgrounds: [],
  ...extra,
});
const call = (route, supporter, body = {}, extra = () => undefined) =>
  withFetch(
    (request) => {
      const own = extra(request);
      if (own !== undefined) return own;
      if (request.host === "api.kick.com") return { data: [{ user_id: 42, name: "NightOwl" }] };
      if (request.table === "sidekick_supporters") return [supporter];
      if (request.table === "sidekick_box_days") return request.method === "PATCH" ? [{}] : new Response(null, { status: 204 });
      return undefined;
    },
    () => callRoute(handler, { method: "POST", route, body }),
  );
const boxDay = (minutes, extra) => ({ day: today(), minutes, opened_at: null, last_beat: null, ...extra });

test("beat counts today's minutes, and the sixtieth earns a box", async () => {
  // Not in the first minutes of a day, where the time before midnight would not count.
  if (Date.now() % DAY < 10 * MINUTE) return;
  const last = new Date(Date.now() - 5 * MINUTE - 500).toISOString();
  const { result, seen } = await call("beat", row({ sidekick_box_days: [boxDay(54, { last_beat: last })] }));
  assert.deepEqual(result.body, { minutesToday: 59, boxes: 0 });
  const patch = seen.find((r) => r.method === "PATCH");
  assert.equal(patch.body.minutes, 59);
  // Only if nobody else counted the same time meanwhile.
  assert.equal(patch.query.get("last_beat"), `eq.${last}`);
  const full = await call("beat", row({ sidekick_box_days: [boxDay(55, { last_beat: last })] }));
  assert.deepEqual(full.result.body, { minutesToday: 60, boxes: 1 });
});

test("beat starts a day with no minutes and clears old ones", async () => {
  const { result, seen } = await call("beat", row(), { start: true });
  assert.deepEqual(result.body, { minutesToday: 0, boxes: 0 });
  assert.equal(seen.find((r) => r.method === "POST" && r.table === "sidekick_box_days").body.minutes, 0);
  const cleared = seen.find((r) => r.method === "DELETE");
  assert.equal(cleared.query.get("supporter_id"), "eq.5");
  assert.equal(cleared.query.get("day"), `lt.${ago(60).slice(0, 10)}`);
  assert.equal(cleared.query.get("or"), "(opened_at.not.is.null,minutes.lt.60)");
});

test("beat needs active support, and stores nothing once the box is earned", async () => {
  const ended = row({ sidekick_payments: [{ kind: "once", days: 30, paid_at: ago(100), payment_intent: null }] });
  assert.equal((await call("beat", ended)).result.status, 403);
  const { result, seen } = await call("beat", row({ sidekick_box_days: [boxDay(60, { last_beat: ago(1) })] }));
  assert.deepEqual(result.body, { minutesToday: 60, boxes: 1 });
  assert.equal(
    seen.some((r) => r.table === "sidekick_box_days"),
    false,
  );
});

const opened = (answer) => (request) => (request.table === "rpc/sidekick_open_box" ? answer : undefined);

test("open gives one new piece for one box", async () => {
  const { result, seen } = await call("open", row({ sidekick_box_days: [boxDay(60)] }), {}, opened(true));
  assert.equal(result.status, 200);
  assert.equal(result.body.boxes, 0);
  const piece = LOOKS.find((look) => look.id === result.body.piece);
  assert.ok(piece.rarity);
  assert.deepEqual(seen.find((r) => r.table === "rpc/sidekick_open_box").body, { p_supporter: 5, p_look: piece.id });
});

test("open refuses without a box, for the second of two at once, and while support is paused", async () => {
  assert.equal((await call("open", row())).result.status, 409);
  assert.equal((await call("open", row({ sidekick_box_days: [boxDay(59)] }))).result.status, 409);
  const again = await call("open", row({ sidekick_box_days: [boxDay(60)] }), {}, opened(false));
  assert.deepEqual([again.result.status, again.result.body], [409, { error: "no_box" }]);
  const paused = row({
    sidekick_payments: [{ kind: "once", days: 30, paid_at: ago(100), payment_intent: null }],
    sidekick_box_days: [boxDay(60)],
  });
  assert.equal((await call("open", paused)).result.status, 403);
});

test("open leaves the box waiting when everything is collected", async () => {
  const all = LOOKS.filter((look) => look.rarity).map((look) => ({ look_id: look.id, source: "box", gained_at: ago(1) }));
  const { result, seen } = await call("open", row({ sidekick_looks: all, sidekick_box_days: [boxDay(60)] }));
  assert.deepEqual([result.status, result.body], [200, { piece: null, boxes: 1 }]);
  assert.equal(
    seen.some((r) => r.table?.startsWith("rpc/")),
    false,
  );
});
