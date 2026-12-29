import { test } from "node:test";
import assert from "node:assert/strict";
import { callRoute, withFetch } from "../testing/fake.js";
import { checkLook, publicRow, twitchUser } from "../api/_supporters.js";
import LOOKS from "../api/_looks.json" with { type: "json" };
import handler from "../api/supporters/[route].js";

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const LOOK = {
  palette: "ocean",
  name: "solid",
  ornament: "ring",
  frame: "none",
  background: "gradient",
  flag: null,
  showDays: true,
  showNumber: false,
  sheen: true,
};
const row = (extra) => ({
  id: 5,
  kick_user_id: 42,
  kick_name: "NightOwl",
  twitch_user_id: null,
  twitch_login: null,
  on_twitch: false,
  stripe_customer_id: "cus_secret",
  sub_id: null,
  sub_status: null,
  sub_period_end: null,
  sub_cancels: false,
  number: 7,
  look: LOOK,
  accent: true,
  badge_hidden: false,
  listed: false,
  sidekick_payments: [{ kind: "once", days: 365, paid_at: ago(100), payment_intent: "pi_secret", amount: 3000, currency: "usd" }],
  sidekick_support_grants: [],
  sidekick_looks: [],
  sidekick_box_days: [],
  sidekick_backgrounds: [],
  ...extra,
});

/** Only the asked columns, as the database does. */
const selected = (row, query) => {
  const names = (query.get("select") ?? "*").replace(/\([^)]*\)/g, "").split(",");
  return names.includes("*") ? row : Object.fromEntries(names.map((name) => [name, row[name]]));
};

/** The database holds `rows`; writes answer with the first row. */
const world =
  (rows, extra = () => undefined) =>
  (request) => {
    const own = extra(request);
    if (own !== undefined) return own;
    if (request.host === "api.kick.com") return { data: [{ user_id: 42, name: "NightOwl", profile_picture: "p" }] };
    if (request.table === "sidekick_returns" && request.method === "GET") return [];
    if (request.table === "sidekick_supporters") return rows.map((r) => selected(r, request.query));
    return undefined;
  };
const call = (options, rows = [row()], extra) => withFetch(world(rows, extra), () => callRoute(handler, options));

test("list shows looks and nothing about payments", async () => {
  const { result } = await call({ route: "list", token: null });
  assert.equal(result.status, 200);
  assert.match(result.headers["cache-control"], /s-maxage=60/);
  assert.deepEqual(result.body, [
    {
      kickUserId: 42,
      twitchLogin: null,
      tier: 1,
      past: false,
      look: LOOK,
      ownBackground: null,
      accent: true,
      since: ago(100).slice(0, 10),
      number: null,
      days: 100,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(result.body), /secret|amount|usd|NightOwl/);
});

test("list leaves out hidden people and those who never supported", async () => {
  const { result } = await call({ route: "list" }, [row({ badge_hidden: true }), row({ sidekick_payments: [] })]);
  assert.deepEqual(result.body, []);
});

test("list reads past the first thousand people", async () => {
  const many = Array.from({ length: 1000 }, (_, i) => row({ kick_user_id: i + 1 }));
  const { result } = await withFetch(
    world([], (r) =>
      r.table === "sidekick_supporters" ? (r.query.get("offset") === "0" ? many : [row({ kick_user_id: 5000 })]) : undefined,
    ),
    () => callRoute(handler, { route: "list" }),
  );
  assert.equal(result.body.length, 1001);
});

test("list is an error and not an empty list when the database is down", async () => {
  const { result } = await call({ route: "list" }, [], () => new Response("", { status: 500 }));
  assert.equal(result.status, 502);
});

test("a refunded payment takes the person off the list", async () => {
  const { result } = await call({ route: "list" }, [row()], (r) =>
    r.table === "sidekick_returns" ? [{ payment_intent: "pi_secret", returned_at: ago(1) }] : undefined,
  );
  assert.deepEqual(result.body, []);
});

test("a person whose support ended keeps a grey heart and no look", () => {
  const state = { state: "ended", activeUntil: null, totalDays: 200, since: Date.now() - 300 * DAY };
  const shown = publicRow(row(), state);
  assert.equal(shown.past, true);
  assert.equal(shown.look, null);
  assert.equal(shown.accent, false);
  assert.equal(shown.days, null);
});

test("Twitch is shown only when the person turned it on", () => {
  const state = { state: "once", activeUntil: Date.now() + DAY, totalDays: 1, since: Date.now() - DAY };
  assert.equal(publicRow(row({ twitch_login: "nightowl" }), state).twitchLogin, null);
  assert.equal(publicRow(row({ twitch_login: "nightowl", on_twitch: true }), state).twitchLogin, "nightowl");
});

test("days show until the person turns them off, also before the first saved look", () => {
  const state = { state: "once", activeUntil: Date.now() + DAY, totalDays: 12, since: Date.now() - DAY };
  assert.equal(publicRow(row({ look: {} }), state).days, 12);
  assert.equal(publicRow(row({ look: { ...LOOK, showDays: false } }), state).days, null);
});

test("me tells a stranger that they do not support, and stores nothing", async () => {
  const { result, seen } = await call({ route: "me" }, []);
  assert.equal(result.body.state, "none");
  assert.deepEqual(result.body.owned, []);
  assert.ok(seen.filter((r) => r.table).every((r) => r.method === "GET"));
});

test("me lists owned looks, milestones, boxes and today's minutes", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { result } = await call({ route: "me" }, [
    row({
      sidekick_looks: [{ look_id: "background:echo", source: "start" }],
      sidekick_box_days: [
        { day: "2026-01-01", minutes: 60, opened_at: null },
        { day: "2026-01-02", minutes: 60, opened_at: ago(1) },
        { day: "2026-01-03", minutes: 59, opened_at: null },
        { day: today, minutes: 42, opened_at: null },
      ],
    }),
  ]);
  assert.equal(result.body.state, "once");
  assert.deepEqual(result.body.owned, ["background:echo", "background:dawn"]);
  assert.equal(result.body.boxes, 1);
  assert.equal(result.body.minutesToday, 42);
  assert.equal(result.body.canChoose, false);
  assert.doesNotMatch(JSON.stringify(result.body), /secret/);
});

test("me needs no Kick channel, and a bad token is refused", async () => {
  const { seen } = await call({ route: "me" });
  assert.deepEqual(
    seen.filter((r) => r.host === "api.kick.com").map((r) => r.path),
    ["/public/v1/users"],
  );
  const { result } = await call({ route: "me" }, [], (r) => (r.host === "api.kick.com" ? new Response("", { status: 401 }) : undefined));
  assert.equal(result.status, 401);
});

test("a Kick token given to another app is refused", async () => {
  const introspect = (data) => (r) => (r.path === "/oauth/token/introspect" ? { data } : undefined);
  const mine = { active: true, client_id: "sidekick-kick", token_type: "user" };
  for (const [i, [data, status]] of [
    [{ ...mine, client_id: "some-other-site" }, 403],
    [{ ...mine, client_id: "" }, 403],
    [{ ...mine, token_type: "app" }, 403],
    [{ active: false }, 401],
    [undefined, 401],
  ].entries()) {
    const { result, seen } = await call({ route: "me", token: `a-token-of-another-app-${i}` }, [row()], introspect(data));
    assert.equal(result.status, status, JSON.stringify(data));
    assert.deepEqual(
      seen.filter((r) => r.table),
      [],
    );
  }
});

test("Kick is asked about the same token once", async () => {
  const token = "a-token-seen-twice-in-a-row";
  const asked = async () => (await call({ route: "me", token })).seen.filter((r) => r.path === "/oauth/token/introspect").length;
  assert.deepEqual([await asked(), await asked()], [1, 0]);
});

test("without our own client id nobody is let in", async () => {
  delete process.env.KICK_CLIENT_ID;
  try {
    const { result } = await call({ route: "me", token: "a-token-while-the-env-is-empty" }, [row()], (r) =>
      r.path === "/oauth/token/introspect" ? { data: { active: true, token_type: "user" } } : undefined,
    );
    assert.equal(result.status, 500);
  } finally {
    process.env.KICK_CLIENT_ID = "sidekick-kick";
  }
});

test("me follows a changed Kick name", async () => {
  const { seen } = await call({ route: "me" }, [row({ kick_name: "OldName" })]);
  assert.deepEqual(seen.find((r) => r.method === "PATCH").body, { kick_name: "NightOwl" });
});

const validate = (answer, status = 200) =>
  withFetch(
    () => Response.json(answer, { status }),
    () => twitchUser("t"),
  );

test("a Twitch token counts only when it was given to SideKick", async () => {
  const good = { client_id: "sidekick-twitch", user_id: "9", login: "nightowl" };
  assert.deepEqual((await validate(good)).result, { twitchUserId: "9", login: "nightowl" });
  await assert.rejects(validate({ ...good, client_id: "someone-else" }), { status: 403 });
  await assert.rejects(validate({}, 401), { status: 403 });
});

test("checkLook takes basic looks and owned ones", () => {
  assert.deepEqual(checkLook(LOOK, []), LOOK);
  assert.equal(checkLook({ ...LOOK, background: "echo" }, ["background:echo"]).background, "echo");
  assert.throws(() => checkLook({ ...LOOK, background: "echo" }, []), { status: 403 });
  assert.throws(() => checkLook({ ...LOOK, background: "nonsense" }, []), { status: 400 });
  assert.throws(() => checkLook({ ...LOOK, background: "wings" }, ["ornament:wings"]), { status: 400 });
  assert.throws(() => checkLook({ ...LOOK, sheen: "yes" }, []), { status: 400 });
  assert.throws(() => checkLook({ ...LOOK, flag: "../x" }, []), { status: 400 });
  assert.equal(checkLook({ ...LOOK, nameColor: false }, []).nameColor, false);
  assert.throws(() => checkLook({ ...LOOK, nameColor: "no" }, []), { status: 400 });
  assert.throws(() => checkLook({ ...LOOK, palette: ["ocean"] }, []), { status: 400 });
  assert.throws(() => checkLook(null, []), { status: 400 });
  assert.equal(checkLook({ ...LOOK, flag: "cz", evil: 1 }, []).evil, undefined);
});

const post = (route, body, rows, extra) =>
  call({ method: "POST", route, body }, rows, (r) => {
    const own = extra?.(r);
    if (own !== undefined) return own;
    return r.method !== "GET" && r.host === "db.test" ? [row()] : undefined;
  });
const ended = () => row({ sidekick_payments: [{ kind: "once", days: 30, paid_at: ago(100) }] });

const CROP = { id: "0b9c2d1e-1111-4222-8333-444455556666.mp4", x: 0, y: 0.25, zoom: 3 };

test("checkLook takes a crop of one file and only sane numbers", () => {
  assert.deepEqual(checkLook({ ...LOOK, crop: { ...CROP, evil: 1 } }, []).crop, CROP);
  assert.equal(checkLook({ ...LOOK, crop: null }, []).crop, null);
  for (const odd of [{ ...CROP, x: -1 }, { ...CROP, y: "0" }, { ...CROP, zoom: 4 }, { ...CROP, id: "../x" }, 7])
    assert.throws(() => checkLook({ ...LOOK, crop: odd }, []), { status: 400 });
});

test("the list shows the crop of the approved background only, never the name of one that waits", () => {
  const state = { activeUntil: Date.now() + DAY, totalDays: 1, since: Date.now() };
  const wearing = (id) =>
    publicRow(
      row({ look: { ...LOOK, background: "own", crop: CROP }, sidekick_backgrounds: [{ id, status: "approved", created_at: ago(1) }] }),
      state,
    ).look.crop;
  assert.deepEqual(wearing(CROP.id), CROP);
  assert.equal(wearing("0b9c2d1e-1111-4222-8333-444455557777.jpg"), undefined);
});

test("somebody without a heart stays on the list only while they support", async () => {
  const look = { ...LOOK, heart: false };
  const list = async (rows) => (await call({ route: "list", token: null }, rows)).result.body;
  assert.equal((await list([row({ look })]))[0].look.heart, false);
  assert.deepEqual(await list([row({ look, sidekick_payments: [{ kind: "once", days: 30, paid_at: ago(100) }] })]), []);
});

test("look saves what an active supporter picked", async () => {
  const { result, seen } = await post("look", { look: LOOK, accent: false });
  assert.equal(result.status, 204);
  assert.deepEqual(seen.at(-1).body, { look: LOOK, accent: false });
  assert.equal(seen.at(-1).query.get("id"), "eq.5");
});

test("an app that does not know the name's switch leaves it as it is", async () => {
  const off = () => row({ look: { ...LOOK, nameColor: false } });
  const saved = async (look) => (await post("look", { look }, [off()])).seen.at(-1).body.look.nameColor;
  assert.equal(await saved(LOOK), false);
  assert.equal(await saved({ ...LOOK, nameColor: true }), true);
});

test("without support a look is refused, but hiding always works", async () => {
  assert.equal((await post("look", { look: LOOK }, [ended()])).result.status, 403);
  assert.equal((await post("look", { badgeHidden: true }, [ended()])).result.status, 204);
  assert.equal((await post("look", { badgeHidden: true }, [])).result.status, 403);
  assert.equal((await post("look", {})).result.status, 400);
  assert.equal((await post("look", { listed: "yes" })).result.status, 400);
});

test("choose gives one common or rare look, once", async () => {
  const { result, seen } = await post("choose", { id: "background:echo" });
  assert.equal(result.status, 204);
  assert.deepEqual(seen.at(-1).body, { supporter_id: 5, look_id: "background:echo", source: "start" });
  for (const id of ["ornament:wings", "palette:ocean", "nope"]) assert.equal((await post("choose", { id })).result.status, 400, id);
  assert.equal((await post("choose", { id: "background:echo" }, [ended()])).result.status, 403);
  const taken = (r) => (r.table === "sidekick_looks" ? new Response("", { status: 409 }) : undefined);
  assert.equal((await post("choose", { id: "background:echo" }, undefined, taken)).result.status, 409);
});

const twitch = (r) => (r.host === "id.twitch.tv" ? { client_id: "sidekick-twitch", user_id: "9", login: "nightowl" } : undefined);

test("link adds the Twitch account, unless another supporter has it", async () => {
  const { result, seen } = await post("link", { twitchToken: "t" }, undefined, twitch);
  assert.deepEqual(result.body, { login: "nightowl" });
  assert.deepEqual(seen.at(-1).body, { twitch_user_id: "9", twitch_login: "nightowl", on_twitch: true });
  const taken = (r) => twitch(r) ?? (r.method === "PATCH" ? new Response("", { status: 409 }) : undefined);
  const refused = await post("link", { twitchToken: "t" }, undefined, taken);
  assert.equal(refused.result.status, 409);
  assert.deepEqual(refused.result.body, { error: "twitch_taken" });
});

test("unlink forgets the Twitch account", async () => {
  const { seen } = await post("unlink", {});
  assert.deepEqual(seen.at(-1).body, { twitch_user_id: null, twitch_login: null, on_twitch: false });
});

test("only an admin gives days, and only a sane number of them", async () => {
  const admin = (r) => (r.host === "api.kick.com" ? { data: [{ user_id: r.query.has("id") ? 77 : 1, name: "Tygrik" }] } : undefined);
  const grant = (body, extra = admin) => post("grant", body, undefined, extra);
  const { result, seen } = await grant({ kickUserId: 77, days: 30, note: "thanks" });
  assert.equal(result.status, 204);
  assert.deepEqual(seen.at(-1).body, { supporter_id: 5, days: 30, note: "thanks" });
  for (const days of [0, 3651, 1.5, "30"]) assert.equal((await grant({ kickUserId: 77, days })).result.status, 400);
  assert.equal((await grant({ kickUserId: 77, days: 30 }, () => undefined)).result.status, 403);
});

test("an unknown route is 404 and a wrong method 405", async () => {
  assert.equal((await call({ route: "constructor" })).result.status, 404);
  assert.equal((await call({ route: "look" })).result.status, 405);
});

const thanksRow = (id, extra = {}) => row({ id, kick_user_id: id, kick_name: `Person${id}`, listed: true, ...extra });
const paid = (days, before) => [{ kind: "once", days, paid_at: ago(before), payment_intent: null }];

test("thanks names only people who agreed and support now, longest first", async () => {
  const rows = [
    thanksRow(1, { sidekick_payments: paid(365, 10) }),
    thanksRow(2, { sidekick_payments: paid(365, 200) }),
    thanksRow(3, { listed: false }),
    thanksRow(4, { sidekick_payments: paid(30, 100) }),
    thanksRow(5, { sidekick_payments: [] }),
  ];
  const { result } = await call({ route: "thanks", token: null }, rows);
  assert.equal(result.status, 200);
  assert.match(result.headers["cache-control"], /s-maxage=60/);
  // No ids or amounts.
  assert.deepEqual(result.body, {
    total: 2,
    people: [
      { name: "Person2", tier: 2, palette: "ocean", nameStyle: "solid", since: ago(200).slice(0, 10), days: 200 },
      { name: "Person1", tier: 0, palette: "ocean", nameStyle: "solid", since: ago(10).slice(0, 10), days: 10 },
    ],
  });
});

test("thanks shows sixty people and counts the rest, also with no saved look", async () => {
  const rows = Array.from({ length: 70 }, (_, i) => thanksRow(i + 1, { look: {} }));
  const { result } = await call({ route: "thanks", token: null }, rows);
  assert.equal(result.body.total, 70);
  assert.equal(result.body.people.length, 60);
  const { name, palette, nameStyle } = result.body.people[0];
  assert.deepEqual([name, palette, nameStyle], ["Person1", "sidekick", "gradient"]);
});

test("thanks keeps the number of days from people who hide it on their card", async () => {
  const { result } = await call({ route: "thanks", token: null }, [thanksRow(1, { look: { ...LOOK, showDays: false } })]);
  assert.equal(result.body.people[0].days, null);
});

test("thanks respects a hidden heart", async () => {
  const { result } = await call({ route: "thanks", token: null }, [thanksRow(1, { badge_hidden: true })]);
  assert.deepEqual(result.body, { total: 0, people: [] });
});

const daysRow = (days, extra) =>
  row({ sidekick_payments: [{ kind: "once", days: 999, paid_at: ago(days), payment_intent: null }], ...extra });
const milestones = (body) => body.owned.filter((id) => ["dawn", "planet", "eclipse", "galaxy"].includes(id.split(":")[1]));

test("a milestone look belongs to people from its day on", async () => {
  const owned = async (days) => milestones((await call({ route: "me" }, [daysRow(days)])).result.body);
  assert.deepEqual(await owned(89.9), []);
  assert.deepEqual(await owned(90.1), ["background:dawn"]);
  assert.deepEqual(await owned(180.1), ["background:dawn", "background:planet"]);
  assert.deepEqual(await owned(730.1), ["background:dawn", "background:planet", "background:eclipse", "background:galaxy"]);
});

test("a milestone look can be worn from its day on, and never chosen for free", async () => {
  const wear = (days) =>
    call({ method: "POST", route: "look", body: { look: { ...LOOK, background: "dawn" } } }, [daysRow(days)], (r) =>
      r.method === "PATCH" ? {} : undefined,
    );
  assert.equal((await wear(80)).result.status, 403);
  assert.equal((await wear(91)).result.status, 204);
  assert.equal((await call({ method: "POST", route: "choose", body: { id: "background:dawn" } }, [daysRow(5)])).result.status, 400);
});

test("design draws every palette and name style", async () => {
  const { result } = await call({ route: "design", token: null });
  assert.equal(result.status, 200);
  const { hearts, names, paints } = result.body;
  for (const { id, slot } of LOOKS) {
    const piece = id.split(":")[1];
    if (slot === "palette") assert.equal(hearts[piece].length, 5);
    if (slot === "name") assert.ok(paints[piece] ?? names.ocean[piece], id);
  }
});

test("the overlay may read list and design from a browser, and no other site or route", async () => {
  const allowed = async (route, origin) =>
    (await call({ route, headers: { origin, authorization: "Bearer x" } })).result.headers["access-control-allow-origin"];
  for (const route of ["list", "design"]) {
    assert.equal(await allowed(route, "https://botti2k.com"), "https://botti2k.com");
    assert.equal(await allowed(route, "https://botti2k.com.evil.test"), undefined);
  }
  assert.equal(await allowed("me", "https://botti2k.com"), undefined);
});
