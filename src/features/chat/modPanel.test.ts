import { describe, expect, it } from "vitest";
import type { ChatPrediction } from "@/kick/types";
import { isUnresolved } from "./modPanel";

const prediction = (state: ChatPrediction["state"]): ChatPrediction => ({
  id: "p1",
  title: "Wins the round?",
  state,
  endsAt: null,
  outcomes: [
    { id: "a", title: "Yes", amount: 10, returnRate: null },
    { id: "b", title: "No", amount: 5, returnRate: null },
  ],
  winningOutcomeId: null,
  userVote: null,
  settledAt: null,
});

describe("isUnresolved", () => {
  it("is true while bets are open or closed but no winner is picked", () => {
    expect(isUnresolved(prediction("ACTIVE"))).toBe(true);
    expect(isUnresolved(prediction("LOCKED"))).toBe(true);
  });

  it("is false once it is resolved or cancelled, and with none at all", () => {
    expect(isUnresolved(prediction("RESOLVED"))).toBe(false);
    expect(isUnresolved(prediction("CANCELLED"))).toBe(false);
    expect(isUnresolved(null)).toBe(false);
    expect(isUnresolved(undefined)).toBe(false);
  });
});
