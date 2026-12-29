import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { withFetch } from "../testing/fake.js";
import { POST } from "../api/supporters/webhook.js";

process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";

const OURS = { app: "sidekick", supporter_id: "5" };
const T = 1_790_000_000;
const signer = new Stripe("sk_test_x");

const event = (type, object, extra) => ({ id: "evt_1", object: "event", type, created: T, data: { object }, ...extra });
const session = (extra) => ({
  id: "cs_1",
  object: "checkout.session",
  mode: "payment",
  payment_status: "paid",
  currency: "usd",
  amount_total: 3000,
  payment_intent: "pi_1",
  metadata: OURS,
  ...extra,
});
const invoice = (extra) => ({
  id: "in_1",
  object: "invoice",
  currency: "usd",
  amount_paid: 300,
  period_start: T,
  period_end: T,
  status_transitions: { paid_at: T + 5 },
  parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: OURS } },
  lines: { data: [{ parent: { type: "subscription_item_details" }, period: { start: T, end: T + 2_592_000 } }] },
  payments: {
    data: [
      { status: "canceled", payment: { payment_intent: "pi_failed" } },
      { status: "paid", payment: { payment_intent: "pi_2" } },
    ],
  },
  ...extra,
});
const subscription = (extra) => ({
  id: "sub_1",
  object: "subscription",
  status: "active",
  cancel_at_period_end: false,
  cancel_at: null,
  metadata: OURS,
  items: { data: [{ current_period_end: T + 2_592_000 }] },
  ...extra,
});

/** Sends the event as Stripe would. `stripe` holds what Stripe answers when asked for the object again. */
async function send(body, { stripe, database = () => new Response("[]", { status: 201 }), signature } = {}) {
  const payload = JSON.stringify(body);
  const header = signature ?? signer.webhooks.generateTestHeaderString({ payload, secret: "whsec_x" });
  const logged = [];
  const real = console.error;
  console.error = (...line) => logged.push(line.join(" "));
  try {
    const { result, seen } = await withFetch(
      (r) => (r.host === "api.stripe.com" ? stripe : r.host === "db.test" ? database(r) : undefined),
      () => POST(new Request("https://x.test/", { method: "POST", body: payload, headers: { "stripe-signature": header } })),
    );
    return {
      status: result.status,
      writes: seen.filter((r) => r.host === "db.test"),
      asked: seen.filter((r) => r.host !== "db.test"),
      logged,
    };
  } finally {
    console.error = real;
  }
}

test("a wrong signature writes nothing", async () => {
  const { status, writes } = await send(event("checkout.session.completed", session()), { signature: "t=1,v1=00" });
  assert.equal(status, 400);
  assert.equal(writes.length, 0);
});

test("a one-time payment stores days counted from the paid amount, once", async () => {
  const cheat = session({ amount_total: 1000, metadata: { ...OURS, days: "3650" } });
  const { status, writes } = await send(event("checkout.session.completed", cheat));
  assert.equal(status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, "sidekick_payments");
  assert.equal(writes[0].query.get("on_conflict"), "stripe_id");
  assert.match(writes[0].headers.Prefer, /ignore-duplicates/);
  assert.deepEqual(writes[0].body, {
    supporter_id: 5,
    stripe_id: "cs_1",
    payment_intent: "pi_1",
    kind: "once",
    amount: 1000,
    currency: "usd",
    days: 60,
    paid_at: new Date(T * 1000).toISOString(),
  });
});

test("a payment still on its way waits for the event that it arrived", async () => {
  assert.equal((await send(event("checkout.session.completed", session({ payment_status: "unpaid" })))).writes.length, 0);
  assert.equal((await send(event("checkout.session.async_payment_succeeded", session()))).writes.length, 1);
});

test("the start of a monthly support is no one-time payment", async () => {
  const { status, writes } = await send(event("checkout.session.completed", session({ mode: "subscription", amount_total: 300 })));
  assert.equal(status, 200);
  assert.equal(writes.length, 0);
});

test("a paid month stores its period and payment as Stripe has them now", async () => {
  const old = { id: "in_1", object: "invoice" };
  const { writes, asked } = await send(event("invoice.paid", old), { stripe: invoice() });
  assert.equal(asked[0].path, "/v1/invoices/in_1");
  assert.deepEqual(writes[0].body, {
    supporter_id: 5,
    stripe_id: "in_1",
    payment_intent: "pi_2",
    kind: "month",
    amount: 300,
    currency: "usd",
    period_start: new Date(T * 1000).toISOString(),
    period_end: new Date((T + 2_592_000) * 1000).toISOString(),
    paid_at: new Date((T + 5) * 1000).toISOString(),
  });
});

test("payments of the owner's other business are left alone", async () => {
  const foreign = await send(event("checkout.session.completed", session({ metadata: {}, client_reference_id: "5" })));
  assert.deepEqual([foreign.status, foreign.writes.length, foreign.logged.length], [200, 0, 0]);
  const bill = await send(event("invoice.paid", { id: "in_1" }), { stripe: invoice({ parent: null }) });
  assert.deepEqual([bill.status, bill.writes.length], [200, 0]);
  const other = await send(event("customer.created", { id: "cus_1" }));
  assert.deepEqual([other.status, other.writes.length], [200, 0]);
});

test("a payment of ours that fits no plan is logged without personal data", async () => {
  for (const odd of [{ amount_total: 3050 }, { currency: "eur" }]) {
    const { status, writes, logged } = await send(
      event("checkout.session.completed", session({ ...odd, customer_details: { email: "a@b.cz" } })),
    );
    assert.deepEqual([status, writes.length, logged.length], [200, 0, 1]);
    assert.doesNotMatch(logged[0], /a@b/);
  }
});

test("a failed save makes Stripe send the event again", async () => {
  for (const code of [500, 409]) {
    const { status } = await send(event("checkout.session.completed", session()), { database: () => new Response("", { status: code }) });
    assert.equal(status, 500);
  }
});

test("a full refund and a lost dispute return the payment, also before it is stored", async () => {
  const refund = await send(event("charge.refunded", { id: "ch_1", object: "charge", refunded: true, payment_intent: "pi_2" }));
  assert.equal(refund.writes[0].table, "sidekick_returns");
  assert.deepEqual(refund.writes[0].body, { payment_intent: "pi_2", returned_at: new Date(T * 1000).toISOString() });
  const lost = await send(event("charge.dispute.closed", { id: "dp_1", object: "dispute", status: "lost", payment_intent: "pi_2" }));
  assert.equal(lost.writes.length, 1);
});

test("a partial refund and a won dispute change nothing", async () => {
  const part = await send(event("charge.refunded", { id: "ch_1", refunded: false, amount_refunded: 100, payment_intent: "pi_2" }));
  const won = await send(event("charge.dispute.closed", { id: "dp_1", status: "won", payment_intent: "pi_2" }));
  assert.equal(part.writes.length + won.writes.length, 0);
});

test("a subscription is stored unless something newer is there", async () => {
  const { writes } = await send(event("customer.subscription.created", { id: "sub_1" }), { stripe: subscription() });
  assert.equal(writes[0].method, "PATCH");
  assert.equal(writes[0].query.get("id"), "eq.5");
  assert.deepEqual(writes[0].query.getAll("or"), [`(sub_event_at.is.null,sub_event_at.lte."${new Date(T * 1000).toISOString()}")`]);
  assert.deepEqual(writes[0].body, {
    sub_id: "sub_1",
    sub_status: "active",
    sub_period_end: new Date((T + 2_592_000) * 1000).toISOString(),
    sub_cancels: false,
    sub_event_at: new Date(T * 1000).toISOString(),
  });
});

test("both ways to cancel count", async () => {
  for (const how of [{ cancel_at_period_end: true }, { cancel_at: T + 100 }]) {
    const { writes } = await send(event("customer.subscription.updated", { id: "sub_1" }), { stripe: subscription(how) });
    assert.equal(writes[0].body.sub_cancels, true);
  }
});

test("the end of an old subscription does not touch a new one", async () => {
  const { writes } = await send(event("customer.subscription.deleted", { id: "sub_1" }), { stripe: subscription({ status: "canceled" }) });
  assert.equal(writes[0].query.getAll("or")[1], "(sub_id.is.null,sub_id.eq.sub_1)");
});
