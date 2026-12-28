// How long somebody supports SideKick, computed from their payments every time. Pure; tested in server/test/support.js.

export const DAY_MS = 86_400_000;
/** While Stripe still tries to charge for the next month. It also covers a renewal that is paid an hour after the last month ended. */
const GRACE_MS = 7 * DAY_MS;

/** Days for an own amount in dollars, or null when it is not a whole number from 5 to 300. */
export function daysForAmount(usd) {
  if (!Number.isInteger(usd) || usd < 5 || usd > 300) return null;
  return usd < 30 ? usd * 6 : Math.floor((usd * 365) / 30);
}

/** Joins stretches of time that touch or overlap; `from` ascending in the result. */
function merge(stretches) {
  const merged = [];
  for (const { from, to } of [...stretches].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  return merged;
}

/** One-time days are spent only outside `months`, each from the moment it was paid. */
function spendCredits(credits, months) {
  const times = new Set([...credits.map((c) => c.at), ...months.flatMap((m) => [m.from, m.to])]);
  const spent = [];
  let balance = 0;
  const sorted = [...times].sort((a, b) => a - b);
  sorted.forEach((time, i) => {
    for (const credit of credits) if (credit.at === time) balance += credit.ms;
    if (balance === 0 || months.some((m) => m.from <= time && time < m.to)) return;
    const used = Math.min(balance, (sorted[i + 1] ?? Infinity) - time);
    spent.push({ from: time, to: time + used });
    balance -= used;
  });
  return spent;
}

/**
 * Times are milliseconds.
 * payments: `{ kind: "once", paidAt, days }` or `{ kind: "month", paidAt, periodStart, periodEnd }`, both with an optional `returnedAt`
 * grants: `{ days, at }`, given by hand
 * sub: `{ status, periodEnd, cancels }` as Stripe last told us, or null
 */
export function supportState({ payments, grants, sub, now }) {
  const kept = payments.filter((p) => !p.returnedAt);
  const paid = merge(kept.filter((p) => p.kind === "month").map((p) => ({ from: p.periodStart, to: p.periodEnd })));
  const credits = [
    ...kept.filter((p) => p.kind === "once").map((p) => ({ at: p.paidAt, ms: p.days * DAY_MS })),
    ...grants.map((g) => ({ at: g.at, ms: g.days * DAY_MS })),
  ];
  const renews = sub !== null && !sub.cancels && (sub.status === "active" || sub.status === "past_due");
  const failed = sub?.status === "past_due";
  const lastEnd = paid.at(-1)?.to;
  const months = renews && lastEnd ? merge([...paid, { from: lastEnd, to: lastEnd + GRACE_MS }]) : paid;
  const spent = spendCredits(credits, months);

  const covers = (stretch) => stretch.from <= now && now < stretch.to;
  const all = merge([...months, ...spent]);
  const lived = [...paid, ...spent].reduce((sum, s) => sum + Math.max(0, Math.min(s.to, now) - s.from), 0);
  const inMonth = months.some(covers);
  const activeUntil = all.find(covers)?.to ?? null;

  let state = "none";
  if (failed && lastEnd && lastEnd <= now) state = "failed";
  else if (inMonth) state = sub === null || renews ? "month" : "cancelled";
  else if (activeUntil) state = "once";
  else if (all.length > 0) state = "ended";

  return {
    state,
    activeUntil,
    nextPaymentAt: state === "month" && sub ? sub.periodEnd : null,
    totalDays: Math.floor(lived / DAY_MS),
    since: all[0]?.from ?? null,
  };
}
