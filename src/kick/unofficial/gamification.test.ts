import { describe, expect, it } from "vitest";
import { sortChallenges, type Challenge } from "./gamification";

const challenge = (id: string, extra: Partial<Challenge>): Challenge => ({
  id,
  name: id,
  recurrence: "",
  status: "in_progress",
  conditionType: "watch_time_minutes",
  progress: 0,
  threshold: 60,
  endsAt: null,
  winner: null,
  odds: [],
  consolationMinutes: null,
  isEvent: true,
  featured: false,
  ...extra,
});

describe("sortChallenges", () => {
  it("puts ready boxes first, then in progress, then claimed; featured before others, daily last among equals", () => {
    const list = [
      challenge("claimed", { status: "claimed" }),
      challenge("daily", { recurrence: "daily", isEvent: false }),
      challenge("event", {}),
      challenge("featured", { featured: true }),
      challenge("ready", { progress: 60 }),
    ];
    expect(sortChallenges(list).map((c) => c.id)).toEqual(["ready", "featured", "event", "daily", "claimed"]);
  });
});
