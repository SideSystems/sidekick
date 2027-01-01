import { describe, expect, it } from "vitest";
import { mergeBet, mergePrediction, mergeRead, predictionPicks } from "@/features/chat/chatBuffer";
import { toChatEvent } from "./chatPayloads";
import { addToBet, parsePrediction } from "./prediction";

const raw = {
  id: "01PRED",
  title: "Will he win?",
  state: "ACTIVE",
  created_at: "2026-10-07T12:00:00Z",
  duration: 120,
  outcomes: [
    { id: "o1", title: "Yes", total_vote_amount: 3000, return_rate: 2 },
    { id: "o2", title: "No", total_vote_amount: 1000, return_rate: 5 },
  ],
};

describe("parsePrediction", () => {
  it("reads the outcomes, the deadline and the viewer's own bet", () => {
    const prediction = parsePrediction(raw, { outcome_id: "o2", total_vote_amount: 250 });
    expect(prediction).toMatchObject({
      id: "01PRED",
      title: "Will he win?",
      state: "ACTIVE",
      endsAt: Date.parse("2026-10-07T12:02:00Z"),
      winningOutcomeId: null,
      userVote: { outcomeId: "o2", amount: 250 },
    });
    expect(prediction?.outcomes).toEqual([
      { id: "o1", title: "Yes", amount: 3000, returnRate: 2 },
      { id: "o2", title: "No", amount: 1000, returnRate: 5 },
    ]);
  });

  it("accepts numeric ids and the American spelling of cancelled", () => {
    const prediction = parsePrediction({ ...raw, id: 7, state: "canceled", outcomes: raw.outcomes.map((o, i) => ({ ...o, id: i + 1 })) });
    expect(prediction?.id).toBe("7");
    expect(prediction?.state).toBe("CANCELLED");
    expect(prediction?.outcomes.map((o) => o.id)).toEqual(["1", "2"]);
  });

  it("rejects what is not a prediction", () => {
    expect(parsePrediction(null)).toBeNull();
    expect(parsePrediction({ ...raw, outcomes: [raw.outcomes[0]] })).toBeNull();
    expect(parsePrediction({ ...raw, state: "SOMETHING" })).toBeNull();
  });
});

describe("addToBet", () => {
  it("starts a bet, and adds to one instead of replacing it", () => {
    expect(addToBet(null, "o1", 100)).toEqual({ outcomeId: "o1", amount: 100 });
    expect(addToBet({ outcomeId: "o1", amount: 100 }, "o1", 50)).toEqual({ outcomeId: "o1", amount: 150 });
  });
});

describe("prediction events", () => {
  it("turns created and updated into a prediction event", () => {
    const created = toChatEvent("PredictionCreated", { prediction: raw });
    expect(created).toMatchObject({ type: "prediction", created: true });
    const updated = toChatEvent("PredictionUpdated", { prediction: raw });
    expect(updated).toMatchObject({ type: "prediction", created: false });
  });
});

describe("mergePrediction", () => {
  const mine = parsePrediction(raw, { outcome_id: "o1", total_vote_amount: 100 });
  const update = parsePrediction({ ...raw, state: "RESOLVED", winning_outcome_id: "o1" });

  it("keeps our bet through updates of the same prediction and notes when it ended", () => {
    if (!mine || !update) throw new Error("fixtures");
    const merged = mergePrediction(mine, update, false, 5_000);
    expect(merged.userVote).toEqual({ outcomeId: "o1", amount: 100 });
    expect(merged.settledAt).toBe(5_000);
    // A later update doesn't restart the clock.
    expect(mergePrediction(merged, update, false, 9_000).settledAt).toBe(5_000);
  });

  it("starts without a bet when a new prediction is created", () => {
    if (!mine) throw new Error("fixtures");
    const next = parsePrediction({ ...raw, id: "01NEXT" });
    if (!next) throw new Error("fixtures");
    expect(mergePrediction(mine, next, true).userVote).toBeNull();
  });
});

describe("mergeBet", () => {
  const asked = parsePrediction(raw, { outcome_id: "o1", total_vote_amount: 100 });
  const locked = parsePrediction({ ...raw, state: "LOCKED" }, { outcome_id: "o1", total_vote_amount: 100 });
  const answer = parsePrediction(raw, { outcome_id: "o1", total_vote_amount: 150 });
  const next = parsePrediction({ ...raw, id: "01NEXT" });
  if (!asked || !locked || !answer || !next) throw new Error("fixtures");

  it("takes Kick's total, or adds the points itself when Kick sends none", () => {
    expect(mergeBet(asked, asked, answer, "o1", 50).userVote).toEqual({ outcomeId: "o1", amount: 150 });
    expect(mergeBet(asked, asked, null, "o1", 50).userVote).toEqual({ outcomeId: "o1", amount: 150 });
  });

  it("keeps betting closed when it closed while the bet was on its way", () => {
    for (const updated of [null, answer])
      expect(mergeBet(locked, asked, updated, "o1", 50)).toMatchObject({ state: "LOCKED", userVote: { amount: 150 } });
  });

  it("does not lower a bet that was read higher meanwhile", () => {
    const higher = { ...asked, userVote: { outcomeId: "o1", amount: 200 } };
    for (const updated of [null, answer]) expect(mergeBet(higher, asked, updated, "o1", 50).userVote?.amount).toBe(200);
  });

  it("leaves a newer prediction alone", () => {
    expect(mergeBet(next, asked, answer, "o1", 50)).toBe(next);
  });
});

describe("mergeRead", () => {
  const before = parsePrediction(raw, { outcome_id: "o1", total_vote_amount: 100 });
  const read = parsePrediction(raw, { outcome_id: "o1", total_vote_amount: 120 });
  if (!before || !read) throw new Error("fixtures");

  it("takes the bet it read, unless one was placed since the read began", () => {
    expect(mergeRead(before, read, before.userVote).userVote?.amount).toBe(120);
    const raised = mergeBet(before, before, null, "o1", 50);
    expect(mergeRead(raised, read, before.userVote).userVote?.amount).toBe(150);
  });

  it("takes a higher bet even when another read replaced ours meanwhile", () => {
    const reread = mergeRead(before, { ...before, userVote: { outcomeId: "o1", amount: 100 } }, before.userVote);
    expect(reread.userVote).not.toBe(before.userVote);
    expect(mergeRead(reread, read, before.userVote).userVote?.amount).toBe(120);
  });
});

describe("top bets", () => {
  const top = [{ id: 7, username: "bigbet", amount: 250000 }];
  const withTop = { ...raw, outcomes: [{ ...raw.outcomes[0], top_users: top }, raw.outcomes[1]] };

  it("reads Kick's biggest bets and keeps them through an update that lacks them", () => {
    const fromApi = parsePrediction(withTop);
    const fromSocket = parsePrediction({ ...raw, state: "LOCKED" });
    if (!fromApi || !fromSocket) throw new Error("fixtures");
    expect(fromApi.outcomes[0]?.topUsers).toEqual(top);
    expect(mergePrediction(fromApi, fromSocket, false).outcomes[0]?.topUsers).toEqual(top);
  });

  it("says who bet on which side, the viewer included, only while betting runs", () => {
    const prediction = parsePrediction(withTop, { outcome_id: "o2", total_vote_amount: 50 });
    if (!prediction) throw new Error("fixtures");
    const picks = predictionPicks(prediction, 99);
    expect(picks.get(7)).toEqual({ index: 0, title: "Yes", amount: 250000 });
    expect(picks.get(99)).toEqual({ index: 1, title: "No", amount: 50 });
    expect(predictionPicks({ ...prediction, state: "RESOLVED" }, 99).size).toBe(0);
  });
});
