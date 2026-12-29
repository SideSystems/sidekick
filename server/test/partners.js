import { test } from "node:test";
import assert from "node:assert/strict";
import {
  discordAccount,
  discordUser,
  isOAuthCode,
  findCode,
  isDecision,
  isDiscordId,
  makeCode,
  ownerFrom,
  parseAdminIds,
  showcaseFrom,
} from "../api/_partners.js";

test("parseAdminIds keeps only numbers", () => {
  assert.deepEqual(parseAdminIds("1, 2,x"), new Set([1, 2]));
  assert.equal(parseAdminIds(undefined).size, 0);
});

test("isDiscordId accepts 17 to 20 digits only", () => {
  assert.equal(isDiscordId("100000000000000001"), true);
  assert.equal(isDiscordId("123"), false);
  assert.equal(isDiscordId("21842051107861299a"), false);
  assert.equal(isDiscordId(undefined), false);
});

test("makeCode is SK- and four characters", () => {
  assert.equal(
    makeCode(() => 0),
    "SK-AAAA",
  );
  assert.match(makeCode(), /^SK-[A-Z0-9]{4}$/);
});

test("findCode reads only the custom status", () => {
  const custom = { data: { activities: [{ type: 4, state: "hi sk-ab12" }] } };
  const game = { data: { activities: [{ type: 0, state: "SK-AB12" }] } };
  assert.equal(findCode(custom, "SK-AB12"), "ok");
  assert.equal(findCode(game, "SK-AB12"), "code_missing");
  assert.equal(findCode({}, "SK-AB12"), "code_missing");
});

test("discordUser builds the avatar url", () => {
  const json = { data: { discord_user: { id: "100000000000000001", username: "rivercat", avatar: "abc" } } };
  assert.deepEqual(discordUser(json), {
    username: "rivercat",
    avatarUrl: "https://cdn.discordapp.com/avatars/100000000000000001/abc.png",
  });
  assert.deepEqual(discordUser({ data: { discord_user: { id: "1", username: "x", avatar: null } } }), { username: "x", avatarUrl: null });
});

test("isDecision accepts the three admin decisions", () => {
  assert.equal(isDecision("approved"), true);
  assert.equal(isDecision("rejected"), true);
  assert.equal(isDecision("revoked"), true);
  assert.equal(isDecision("pending"), false);
});

test("ownerFrom needs a user and a channel slug", () => {
  const users = { data: [{ user_id: 5, name: "A", profile_picture: "p" }] };
  assert.deepEqual(ownerFrom(users, { data: [{ slug: "A", broadcaster_user_id: 5 }] }), {
    kickUserId: 5,
    name: "A",
    avatarUrl: "p",
    slug: "a",
  });
  assert.equal(ownerFrom(users, { data: [] }), null);
  assert.equal(ownerFrom({ data: [] }, { data: [{ slug: "a", broadcaster_user_id: 5 }] }), null);
  assert.equal(ownerFrom(users, { data: [{ slug: "a", broadcaster_user_id: 6 }] }), null);
});

test("discordAccount takes the id from Discord's own answer", () => {
  assert.deepEqual(discordAccount({ id: "100000000000000001", username: "rivercat", global_name: "RiverCat", avatar: "abc" }), {
    id: "100000000000000001",
    username: "RiverCat",
    avatarUrl: "https://cdn.discordapp.com/avatars/100000000000000001/abc.png",
  });
  assert.equal(discordAccount({ id: "nope" }), null);
  assert.equal(discordAccount(null), null);
});

test("isOAuthCode refuses what isn't a code", () => {
  assert.equal(isOAuthCode("Xb3kq9ZQ1mN0pLr7Tt2Y"), true);
  assert.equal(isOAuthCode(""), false);
  assert.equal(isOAuthCode("a b&c=d"), false);
  assert.equal(isOAuthCode(undefined), false);
});

test("the partners router answers 404 for inherited object keys", async () => {
  const { default: handler } = await import("../api/partners/[route].js");
  for (const route of ["constructor", "toString", "__proto__"]) {
    let status = 0;
    const res = { setHeader() {}, getHeader() {}, status: (code) => ((status = code), { end() {}, json() {} }) };
    await handler({ query: { route }, method: "GET", headers: {} }, res);
    assert.equal(status, 404, route);
  }
});

test("showcaseFrom puts live partners first and works without Kick", () => {
  const rows = [
    { kick_user_id: 1, slug: "a", name: "A", avatar_url: "old" },
    { kick_user_id: 2, slug: "b", name: "B", avatar_url: null },
    { kick_user_id: 3, slug: "c", name: "C", avatar_url: null },
  ];
  const stream = (id, viewers) => ({ broadcaster_user: { id }, viewer_count: viewers });
  const list = showcaseFrom(rows, [{ user_id: 1, profile_picture: "new" }], [stream(2, 0), stream(3, 9)]);
  assert.deepEqual(
    list.map((p) => p.slug),
    ["c", "b", "a"],
  );
  assert.equal(list[2].avatarUrl, "new");
  assert.deepEqual(list[0].live, { viewers: 9 });
  assert.deepEqual(showcaseFrom(rows, [], [])[0], { slug: "a", name: "A", avatarUrl: "old", live: null });
});
