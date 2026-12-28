import { test } from "node:test";
import assert from "node:assert/strict";
import { daysForAmount, supportState } from "../api/_support.js";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);
const at = (days) => T0 + days * DAY;
const once = (day, days, extra) => ({ kind: "once", paidAt: at(day), days, ...extra });
const month = (from, to, extra) => ({ kind: "month", paidAt: at(from), periodStart: at(from), periodEnd: at(to), ...extra });
const state = (now, { payments = [], grants = [], sub = null } = {}) => supportState({ payments, grants, sub, now: at(now) });
const active = (periodEnd, extra) => ({ status: "active", periodEnd: at(periodEnd), cancels: false, ...extra });

test("an own amount turns into days", () => {
  assert.deepEqual([5, 29, 30, 45, 300].map(daysForAmount), [30, 174, 365, 547, 3650]);
  for (const bad of [4, 301, 7.5, "10", NaN, null, undefined]) assert.equal(daysForAmount(bad), null);
});

test("nobody paid", () => {
  assert.deepEqual(state(5), { state: "none", activeUntil: null, nextPaymentAt: null, totalDays: 0, since: null });
});

test("a running month", () => {
  assert.deepEqual(state(10, { payments: [month(0, 30)], sub: active(30) }), {
    state: "month",
    activeUntil: at(37),
    nextPaymentAt: at(30),
    totalDays: 10,
    since: at(0),
  });
});

test("a pause keeps the days collected before it", () => {
  const result = state(110, { payments: [month(0, 30), month(100, 130)], sub: active(130) });
  assert.equal(result.totalDays, 40);
  assert.equal(result.since, at(0));
});

test("two one-time payments follow each other", () => {
  const result = state(40, { payments: [once(0, 30), once(10, 30)] });
  assert.equal(result.state, "once");
  assert.equal(result.activeUntil, at(60));
  assert.equal(result.nextPaymentAt, null);
  assert.equal(result.totalDays, 40);
});

test("one-time days bought during a month wait for its end", () => {
  const payments = [month(0, 30), once(10, 30)];
  assert.equal(state(20, { payments, sub: active(30, { cancels: true }) }).activeUntil, at(60));
  assert.equal(state(45, { payments, sub: active(30, { status: "canceled" }) }).state, "once");
});

test("a month bought during one-time days pauses them", () => {
  const payments = [once(0, 30), month(10, 40)];
  assert.equal(state(45, { payments, sub: active(40, { status: "canceled" }) }).activeUntil, at(60));
});

test("returned money takes its days back", () => {
  assert.equal(state(10, { payments: [once(0, 30, { returnedAt: at(5) })] }).state, "none");
  const result = state(10, { payments: [once(0, 30), once(1, 365, { returnedAt: at(5) })] });
  assert.equal(result.activeUntil, at(30));
});

test("days given by hand count like a one-time payment", () => {
  const result = state(3, { grants: [{ days: 10, at: at(0) }] });
  assert.equal(result.state, "once");
  assert.equal(result.activeUntil, at(10));
});

test("a cancelled month runs to its end and not a moment longer", () => {
  const sub = active(30, { cancels: true });
  assert.deepEqual(state(29, { payments: [month(0, 30)], sub }), {
    state: "cancelled",
    activeUntil: at(30),
    nextPaymentAt: null,
    totalDays: 29,
    since: at(0),
  });
  assert.equal(state(30.01, { payments: [month(0, 30)], sub }).state, "ended");
});

test("a failed payment leaves seven days to fix it", () => {
  const input = { payments: [month(0, 30)], sub: active(60, { status: "past_due" }) };
  const result = state(33, input);
  assert.equal(result.state, "failed");
  assert.equal(result.activeUntil, at(37));
  assert.equal(result.nextPaymentAt, null);
  assert.equal(result.totalDays, 30, "days nobody paid for do not count");
  assert.equal(state(37.01, input).activeUntil, null);
});

test("a renewal that arrives an hour late does not blink", () => {
  const result = state(30 + 40 / 1440, { payments: [month(0, 30)], sub: active(60) });
  assert.equal(result.state, "month");
  assert.ok(result.activeUntil > at(30 + 40 / 1440));
});

test("one-time days are not lost while a failed month waits", () => {
  const input = { payments: [month(0, 30), once(5, 30)], sub: active(60, { status: "past_due" }) };
  assert.ok(state(50, input).activeUntil >= at(60));
});

test("everything over", () => {
  assert.deepEqual(state(400, { payments: [once(0, 30)] }), {
    state: "ended",
    activeUntil: null,
    nextPaymentAt: null,
    totalDays: 30,
    since: at(0),
  });
});

test("the order of rows does not matter", () => {
  const rows = [once(10, 30), month(0, 30), once(2, 5)];
  assert.deepEqual(state(50, { payments: rows }), state(50, { payments: [...rows].reverse() }));
});
