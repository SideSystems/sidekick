// Stripe for the supporter shop. The card is entered in Stripe's own fields inside the shop page and never reaches this server.

import Stripe from "stripe";
import { HttpError } from "./_partners.js";
import { daysForAmount } from "./_support.js";

/** Marks what this shop sold: the same Stripe account serves other business too. Only this server can set it. */
const APP = "sidekick";
/** A monthly support in one of these states still charges or may charge again. */
const LIVE = new Set(["active", "past_due", "trialing", "unpaid"]);
const MONTH_USD = 3;

/** Made when needed, so routes without payments work without the key. The version is pinned: field names differ between them. */
export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new HttpError(500);
  return new Stripe(key, {
    apiVersion: "2026-12-16.endive",
    httpClient: Stripe.createFetchHttpClient((...args) => fetch(...args)),
  });
}

/** `{ usd, days }` for what the shop offers, `days` null for monthly; null for anything else. The browser never sends a price. */
export function planOf(plan, amount) {
  if (plan === "month") return { usd: MONTH_USD, days: null };
  const usd = plan === "d30" ? 5 : plan === "d365" ? 30 : plan === "custom" ? amount : null;
  const days = daysForAmount(usd);
  return days && { usd, days };
}

/**
 * Printed on every invoice. The buyer gives up the 14 days only when they also get this in writing
 * (Czech Civil Code, 1824a and 1837 l).
 */
const CONFIRMATION = {
  cs:
    "Potvrzení smlouvy o podpoře SideKicku. Zákazník výslovně souhlasil s tím, že digitální výhody dostane hned, před uplynutím lhůty " +
    "pro odstoupení, a vzal na vědomí, že tím jeho právo odstoupit od smlouvy do 14 dnů zaniklo. Zaplacené částky se nevracejí. " +
    "Práva z vadného plnění zůstávají. Prodávající, cena, podmínky a kontakt: https://sidekick.side-systems.eu/terms",
  en:
    "Confirmation of the contract for supporting SideKick. The customer expressly agreed to get the digital perks at once, before the " +
    "withdrawal period ended, and acknowledged that their right to withdraw within 14 days ended with that. Payments are not refunded. " +
    "Rights from faulty performance remain. Seller, price, terms and contact: https://sidekick.side-systems.eu/terms-en",
};

/** Starts a payment at Stripe; returns what the shop page needs to show the card fields. The key is Stripe's public one, made to be seen. */
export async function openCheckout({ customer, supporterId, plan: { usd, days }, lang, shopUrl }) {
  const key = process.env.STRIPE_PUBLISHABLE_KEY;
  if (!key) throw new HttpError(500);
  const stripe = stripeClient();
  if (days === null) await refuseSecondMonth(stripe, customer);
  // An invoice of a subscription takes its footer only from the customer.
  if (days === null) await stripe.customers.update(customer, { invoice_settings: { footer: CONFIRMATION[lang] } });
  const metadata = { app: APP, supporter_id: String(supporterId), withdrawal_waived: lang };
  const month = lang === "cs" ? "Podpora SideKicku, měsíčně" : "SideKick support, monthly";
  const once = lang === "cs" ? `Podpora SideKicku, dní: ${days}` : `SideKick support, ${days} days`;
  const session = await stripe.checkout.sessions.create({
    ui_mode: "elements",
    mode: days === null ? "subscription" : "payment",
    // Other methods leave for their own page and come back the same way whether paid or not.
    allowed_payment_method_types: ["card"],
    customer,
    // The webhook counts days from dollars; Stripe would otherwise offer the person's own currency.
    adaptive_pricing: { enabled: false },
    metadata,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: usd * 100,
          product_data: { name: days === null ? month : once },
          ...(days === null && { recurring: { interval: "month" } }),
        },
      },
    ],
    ...(days === null
      ? { subscription_data: { metadata } }
      : { invoice_creation: { enabled: true, invoice_data: { footer: CONFIRMATION[lang] } } }),
    return_url: `${shopUrl}#paid`,
  });
  return { clientSecret: session.client_secret, key };
}

/** Asks Stripe and not our database, which learns of a new payment a moment later. */
async function refuseSecondMonth(stripe, customer) {
  const subscriptions = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  if (subscriptions.data.some((s) => LIVE.has(s.status))) throw new HttpError(409, { error: "already_monthly" });
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 });
  await Promise.all(open.data.filter((s) => s.mode === "subscription").map((s) => stripe.checkout.sessions.expire(s.id)));
}

const iso = (seconds) => new Date(seconds * 1000).toISOString();

function supporterOf(metadata) {
  return metadata?.app === APP && /^\d+$/.test(metadata.supporter_id) ? Number(metadata.supporter_id) : null;
}

/** The event with its invoice or subscription read again: the event's own copy has the account's API version, and may be old. */
export async function refreshed(event) {
  const { object } = event.data;
  let fresh = object;
  if (event.type === "invoice.paid") fresh = await stripeClient().invoices.retrieve(object.id, { expand: ["payments"] });
  if (event.type.startsWith("customer.subscription.")) fresh = await stripeClient().subscriptions.retrieve(object.id);
  return { ...event, data: { object: fresh } };
}

/**
 * What a (refreshed) event means for our tables: `{ payment }`, `{ sub }`, `{ returned }`, `{ odd: true }` for a payment of ours that
 * fits no plan, or null when it is not ours to handle.
 */
export function rowsFromEvent(event) {
  const { object } = event.data;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return oncePayment(object, event);
    case "invoice.paid":
      return monthPayment(object, event);
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return subscriptionState(object, event);
    case "charge.refunded":
      return object.refunded && object.payment_intent ? returned(object, event) : null;
    case "charge.dispute.closed":
      return object.status === "lost" && object.payment_intent ? returned(object, event) : null;
    default:
      return null;
  }
}

const returned = (object, event) => ({ returned: { payment_intent: object.payment_intent, returned_at: iso(event.created) } });

function oncePayment(session, event) {
  const supporterId = supporterOf(session.metadata);
  if (!supporterId || session.mode !== "payment" || session.payment_status !== "paid") return null;
  const days = session.currency === "usd" ? daysForAmount(session.amount_total / 100) : null;
  if (!days) return { odd: true };
  return {
    payment: {
      supporter_id: supporterId,
      stripe_id: session.id,
      payment_intent: session.payment_intent,
      kind: "once",
      amount: session.amount_total,
      currency: session.currency,
      days,
      paid_at: iso(event.created),
    },
  };
}

function monthPayment(invoice, event) {
  const supporterId = supporterOf(invoice.parent?.subscription_details?.metadata);
  if (!supporterId) return null;
  // The invoice's own period is empty on the first one; the line has the month that was paid.
  const period = invoice.lines.data.find((line) => line.parent?.type === "subscription_item_details")?.period;
  if (!period || period.end <= period.start) return { odd: true };
  return {
    payment: {
      supporter_id: supporterId,
      stripe_id: invoice.id,
      payment_intent: invoice.payments?.data.find((p) => p.status === "paid")?.payment.payment_intent ?? null,
      kind: "month",
      amount: invoice.amount_paid,
      currency: invoice.currency,
      period_start: iso(period.start),
      period_end: iso(period.end),
      paid_at: iso(invoice.status_transitions?.paid_at ?? event.created),
    },
  };
}

function subscriptionState(subscription, event) {
  const supporterId = supporterOf(subscription.metadata);
  if (!supporterId) return null;
  return {
    sub: {
      supporterId,
      live: LIVE.has(subscription.status),
      values: {
        sub_id: subscription.id,
        sub_status: subscription.status,
        sub_period_end: iso(subscription.items.data[0].current_period_end),
        sub_cancels: subscription.cancel_at_period_end || subscription.cancel_at !== null,
        sub_event_at: iso(event.created),
      },
    },
  };
}
