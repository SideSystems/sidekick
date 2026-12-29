import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { callRoute, withFetch } from "../testing/fake.js";
import { readToken, signToken } from "../api/_session.js";
import handler from "../api/supporters/[route].js";

process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_PUBLISHABLE_KEY = "pk_test_x";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.KICK_CLIENT_ID = "kick-id";
process.env.KICK_CLIENT_SECRET = "kick-secret";

const SHOP = "https://sidekick.side-systems.eu";
const sessionToken = () => signToken({ kind: "session", kickUserId: 42, name: "NightOwl" }, 60_000);
const row = (extra) => ({
  id: 5,
  kick_user_id: 42,
  kick_name: "NightOwl",
  stripe_customer_id: "cus_1",
  sidekick_payments: [],
  sidekick_support_grants: [],
  sidekick_looks: [],
  sidekick_box_days: [],
  sidekick_backgrounds: [],
  ...extra,
});

/** Calls a shop route; `subs` and `open` are what Stripe has for the customer. */
async function shop(route, sentBody, { rows = [row()], subs = [], open = [], token = sessionToken(), kick, ...options } = {}) {
  // The page asks for this before every payment.
  const body = route === "checkout" ? { agreed: true, ...sentBody } : sentBody;
  const stripe = (r) => {
    if (r.path.startsWith("/v1/customers")) return { id: "cus_new" };
    if (r.path === "/v1/subscriptions") return { object: "list", data: subs };
    if (r.path === "/v1/checkout/sessions" && r.method === "GET") return { object: "list", data: open };
    if (r.path === "/v1/billing_portal/sessions") return { url: "https://billing.stripe.com/x" };
    if (r.path.startsWith("/v1/checkout/sessions")) return { client_secret: "cs_x_secret_y" };
    return undefined;
  };
  const { result, seen } = await withFetch(
    (r) => {
      if (r.host === "api.stripe.com") return stripe(r);
      if (r.host === "db.test") return r.method === "GET" ? rows : [];
      return kick?.(r);
    },
    () => callRoute(handler, { method: body ? "POST" : "GET", route, body, token, ...options }),
  );
  const sent = (path) => new URLSearchParams(seen.find((r) => r.method === "POST" && r.path === path)?.body);
  return { ...result, seen, sent };
}

test("tokens are good only for their own purpose, unchanged and in time", () => {
  const token = signToken({ kind: "code", name: "x" }, 1000);
  assert.equal(readToken(token, "code").name, "x");
  assert.throws(() => readToken(token, "session"), { status: 401 });
  assert.throws(() => readToken(signToken({ kind: "code" }, -1), "code"), { status: 401 });
  const [head, body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ kind: "code", name: "y", exp: Date.now() + 9999 })).toString("base64url");
  for (const bad of [`${head}.${forged}.${mac}`, `${head}.${body}.`, `${head}.${body}`, "", undefined, 7, `${token}x`]) {
    assert.throws(() => readToken(bad, "code"), { status: 401 });
  }
});

test("a one-time payment page has the right price and belongs to the supporter", async () => {
  for (const [body, cents, days] of [
    [{ plan: "d30" }, "500", "30"],
    [{ plan: "d365", amount: 5 }, "3000", "365"],
    [{ plan: "custom", amount: 45 }, "4500", "547"],
  ]) {
    const { status, body: answer, sent } = await shop("checkout", { ...body, lang: "cs" });
    assert.equal(status, 200);
    assert.deepEqual(answer, { clientSecret: "cs_x_secret_y", key: "pk_test_x" });
    const form = sent("/v1/checkout/sessions");
    assert.equal(form.get("mode"), "payment");
    // Without an invoice the payment is missing from the page where people get their receipts.
    assert.equal(form.get("invoice_creation[enabled]"), "true");
    assert.equal(form.get("customer"), "cus_1");
    assert.equal(form.get("line_items[0][price_data][unit_amount]"), cents);
    assert.equal(form.get("line_items[0][price_data][currency]"), "usd");
    assert.match(form.get("line_items[0][price_data][product_data][name]"), new RegExp(`\\b${days}\\b`));
    assert.equal(form.get("metadata[app]"), "sidekick");
    assert.equal(form.get("metadata[supporter_id]"), "5");
    assert.equal(form.get("ui_mode"), "elements");
    // Other methods leave for their own page and come back the same way whether paid or not.
    assert.equal(form.get("allowed_payment_method_types[0]"), "card");
    assert.equal(form.has("allowed_payment_method_types[1]"), false);
    assert.equal(form.get("return_url"), `${SHOP}/support#paid`);
  }
});

test("a monthly support carries our mark on the subscription", async () => {
  const { sent } = await shop("checkout", { plan: "month" });
  const form = sent("/v1/checkout/sessions");
  assert.equal(form.get("mode"), "subscription");
  // Stripe refuses it here: a subscription has invoices by itself.
  assert.equal(form.has("invoice_creation[enabled]"), false);
  assert.equal(form.get("line_items[0][price_data][unit_amount]"), "300");
  // Only dollars count as days.
  assert.equal(form.get("adaptive_pricing[enabled]"), "false");
  assert.equal(form.get("line_items[0][price_data][recurring][interval]"), "month");
  assert.equal(form.get("subscription_data[metadata][app]"), "sidekick");
  assert.equal(form.get("subscription_data[metadata][supporter_id]"), "5");
  assert.equal(form.get("return_url"), `${SHOP}/support-en#paid`);
});

test("nobody pays without giving up the 14 days, and the invoice confirms it", async () => {
  for (const agreed of [undefined, false, "yes"]) {
    const { status, seen } = await shop("checkout", { plan: "d30", agreed });
    assert.equal(status, 400);
    assert.equal(seen.length, 0);
  }
  const once = (await shop("checkout", { plan: "d30", lang: "cs" })).sent("/v1/checkout/sessions");
  assert.match(once.get("invoice_creation[invoice_data][footer]"), /právo odstoupit od smlouvy do 14 dnů zaniklo/);
  assert.equal(once.get("metadata[withdrawal_waived]"), "cs");
  // A subscription's invoices take it from the customer, so it must be there before the first one.
  const { seen, sent } = await shop("checkout", { plan: "month", lang: "en" });
  assert.match(sent("/v1/customers/cus_1").get("invoice_settings[footer]"), /right to withdraw within 14 days ended/);
  assert.equal(sent("/v1/checkout/sessions").get("subscription_data[metadata][withdrawal_waived]"), "en");
  const posts = seen.filter((r) => r.method === "POST" && r.host === "api.stripe.com").map((r) => r.path);
  assert.ok(posts.indexOf("/v1/customers/cus_1") < posts.indexOf("/v1/checkout/sessions"));
});

test("nobody pays for two months at once", async () => {
  for (const status of ["active", "past_due", "unpaid", "trialing"]) {
    const refused = await shop("checkout", { plan: "month" }, { subs: [{ status }] });
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body, { error: "already_monthly" });
  }
  assert.equal((await shop("checkout", { plan: "month" }, { subs: [{ status: "canceled" }] })).status, 200);
  assert.equal((await shop("checkout", { plan: "d30" }, { subs: [{ status: "active" }] })).status, 200);
});

test("without the public key nothing is made at Stripe", async () => {
  delete process.env.STRIPE_PUBLISHABLE_KEY;
  const { status, seen } = await shop("checkout", { plan: "d30" });
  process.env.STRIPE_PUBLISHABLE_KEY = "pk_test_x";
  assert.equal(status, 500);
  assert.equal(seen.filter((r) => r.host === "api.stripe.com").length, 0);
});

test("a monthly payment page left open in another tab is closed", async () => {
  const open = [
    { id: "cs_month", mode: "subscription" },
    { id: "cs_once", mode: "payment" },
  ];
  const { seen } = await shop("checkout", { plan: "month" }, { open });
  const expired = seen.filter((r) => r.path.endsWith("/expire")).map((r) => r.path);
  assert.deepEqual(expired, ["/v1/checkout/sessions/cs_month/expire"]);
});

test("checkout refuses other plans, other amounts and people not signed in", async () => {
  const bodies = [
    { plan: "year" },
    { plan: "constructor" },
    {},
    ...[4, 301, 7.5, "10", null].map((amount) => ({ plan: "custom", amount })),
  ];
  for (const body of bodies) {
    const { status, seen } = await shop("checkout", body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.equal(seen.length, 0);
  }
  assert.equal((await shop("checkout", { plan: "d30" }, { token: null })).status, 401);
  const code = signToken({ kind: "code", kickUserId: 42, name: "x" }, 60_000);
  assert.equal((await shop("checkout", { plan: "d30" }, { token: code })).status, 401);
});

test("a new customer is made once and remembered", async () => {
  const { seen, sent } = await shop("checkout", { plan: "d30" }, { rows: [row({ stripe_customer_id: null })] });
  const made = seen.find((r) => r.path === "/v1/customers");
  assert.match(JSON.stringify(made.headers), /customer-5/);
  assert.deepEqual(seen.find((r) => r.method === "PATCH").body, { stripe_customer_id: "cus_new" });
  assert.equal(sent("/v1/checkout/sessions").get("customer"), "cus_new");
});

test("the portal opens for the shop and for the app, and only with payments", async () => {
  assert.deepEqual((await shop("portal", { lang: "cs" })).body, { url: "https://billing.stripe.com/x" });
  const kick = (r) => (r.host === "api.kick.com" ? { data: [{ user_id: 42, name: "NightOwl" }] } : undefined);
  assert.equal((await shop("portal", {}, { token: "a-long-enough-kick-token", kick })).status, 200);
  const granted = await shop("portal", {}, { rows: [row({ stripe_customer_id: null })] });
  assert.equal(granted.status, 409);
  assert.deepEqual(granted.body, { error: "no_payments" });
  assert.equal((await shop("portal", {}, { rows: [] })).status, 409);
});

const VERIFIER = "v".repeat(43);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const HOST = { host: "api.test" };
const login = (query) => shop("login", undefined, { token: null, headers: HOST, query: { challenge: CHALLENGE, next: "pay", ...query } });

test("login sends the person to Kick and asks only who they are", async () => {
  const { status, headers } = await login({ plan: "custom", amount: "45", lang: "cs" });
  assert.equal(status, 302);
  const url = new URL(headers.location);
  assert.equal(url.origin + url.pathname, "https://id.kick.com/oauth/authorize");
  assert.equal(url.searchParams.get("scope"), "user:read");
  assert.equal(url.searchParams.get("redirect_uri"), "https://api.test/api/supporters/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=600"]) assert.match(headers["set-cookie"], new RegExp(flag));
});

test("login takes only listed wishes", async () => {
  for (const bad of [
    { next: "https://evil.test" },
    { lang: "xx" },
    { plan: "year" },
    { plan: "custom", amount: "4" },
    { challenge: "short" },
  ]) {
    assert.equal((await login(bad)).status, 400, JSON.stringify(bad));
  }
});

/** Goes through Kick and back; `back` changes what Kick returns. */
async function comeBack(back = {}, query = { plan: "d30", lang: "cs" }) {
  const started = await login(query);
  const state = new URL(started.headers.location).searchParams.get("state");
  const kick = (r) => {
    if (r.path === "/oauth/token") return { access_token: "kick-token-of-the-person" };
    return r.host === "api.kick.com" ? { data: [{ user_id: 42, name: "NightOwl" }] } : undefined;
  };
  const cookie = started.headers["set-cookie"].split(";")[0];
  return shop("callback", undefined, {
    token: null,
    headers: { ...HOST, cookie: `other=1; ${cookie}`, ...back.headers },
    query: { code: "kick-code", state, ...back.query },
    kick,
  });
}

test("the way back carries a code for the page that started, and no Kick token", async () => {
  const { status, headers } = await comeBack();
  assert.equal(status, 302);
  const url = new URL(headers.location);
  assert.equal(url.origin + url.pathname, `${SHOP}/support`);
  assert.doesNotMatch(headers.location, /kick-token/);
  assert.match(headers["set-cookie"], /Max-Age=0/);
  const back = new URLSearchParams(url.hash.slice(1));
  assert.deepEqual([back.get("next"), back.get("plan")], ["pay", "d30"]);

  const swap = (body) => shop("session", body, { token: null });
  const { body } = await swap({ code: back.get("code"), verifier: VERIFIER });
  assert.equal(body.name, "NightOwl");
  assert.equal(readToken(body.token, "session").kickUserId, 42);
  assert.equal((await swap({ code: back.get("code"), verifier: "w".repeat(43) })).status, 401);
  assert.equal((await swap({ code: back.get("code") })).status, 401);
  assert.equal((await swap({ code: body.token, verifier: VERIFIER })).status, 401);
});

test("a way back that did not start here is refused", async () => {
  assert.equal((await comeBack({ query: { state: "other" } })).status, 400);
  assert.equal((await comeBack({ query: { state: undefined } })).status, 400);
  assert.equal((await comeBack({ headers: { cookie: "" } })).status, 400);
});

test("a refused sign-in goes back to the shop with the chosen plan", async () => {
  const { status, headers } = await comeBack({ query: { code: undefined, error: "access_denied" } }, { plan: "custom", amount: "45" });
  assert.equal(status, 302);
  assert.equal(headers.location, `${SHOP}/support-en#error=signin&next=pay&plan=custom&amount=45`);
});

test("only the shop's own page may call from a browser", async () => {
  const ask = (origin) => shop("checkout", undefined, { method: "OPTIONS", token: null, headers: { origin } });
  const ours = await ask(SHOP);
  assert.equal(ours.status, 204);
  assert.equal(ours.headers["access-control-allow-origin"], SHOP);
  assert.match(ours.headers["access-control-allow-headers"], /authorization/i);
  for (const origin of ["https://evil.test", `${SHOP}.evil.test`, "null"]) {
    assert.equal((await ask(origin)).headers["access-control-allow-origin"], undefined);
  }
});

test("checkout puts a person among the supporters only when they tick it, and never takes them off", async () => {
  const listed = (result) => result.seen.filter((r) => r.method === "PATCH" && r.body.listed !== undefined).map((r) => r.body.listed);
  assert.deepEqual(listed(await shop("checkout", { plan: "month", lang: "cs", listed: true })), [true]);
  assert.deepEqual(listed(await shop("checkout", { plan: "month", lang: "cs", listed: false })), []);
  assert.deepEqual(listed(await shop("checkout", { plan: "month", lang: "cs" })), []);
  assert.equal((await shop("checkout", { plan: "month", lang: "cs", listed: "yes" })).status, 400);
});
