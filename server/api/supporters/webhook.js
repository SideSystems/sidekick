// Stripe tells here about payments. Only this turns support on, never the return to the shop page. It has its own file because the
// signature is checked against the raw body. A failure answers 500, and Stripe sends the event again. See server/README.md.

import { refreshed, rowsFromEvent, stripeClient } from "../_stripe.js";
import { db } from "../_supporters.js";

export async function POST(request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response(null, { status: 500 });
  const body = await request.text();
  let event;
  try {
    event = stripeClient().webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await store(event);
    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("supporters webhook", event.type, event.id, error?.message);
    return new Response(null, { status: 500 });
  }
}

/** Every write is safe to repeat: Stripe may send an event twice, and in any order. */
async function store(event) {
  const rows = rowsFromEvent(await refreshed(event));
  if (rows?.odd) console.error("supporters webhook: payment fits no plan", event.type, event.id);
  if (rows?.payment) await insertOnce("sidekick_payments", "stripe_id", rows.payment);
  if (rows?.returned) await insertOnce("sidekick_returns", "payment_intent", rows.returned);
  if (rows?.sub) await storeSubscription(rows.sub);
}

function insertOnce(table, key, row) {
  return db(table, `?on_conflict=${key}`, {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });
}

function storeSubscription({ supporterId, live, values }) {
  const query = new URLSearchParams({ id: `eq.${supporterId}` });
  query.append("or", `(sub_event_at.is.null,sub_event_at.lte."${values.sub_event_at}")`);
  // The end of an old monthly support must not hide the one that replaced it.
  if (!live) query.append("or", `(sub_id.is.null,sub_id.eq.${values.sub_id})`);
  return db("sidekick_supporters", `?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(values),
  });
}
