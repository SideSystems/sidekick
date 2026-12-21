import { describe, expect, it } from "vitest";
import { describeRules, explainRefusal, followersLabel, followGate, formatFollowDuration, hasRestrictions, OPEN_CHAT } from "./chatRules";

describe("formatFollowDuration", () => {
  it("formats Kick's minute values", () => {
    expect(formatFollowDuration(5760)).toBe("4 days");
    expect(formatFollowDuration(1440)).toBe("1 day");
    expect(formatFollowDuration(60)).toBe("1 hour");
    expect(formatFollowDuration(90)).toBe("1 hour 30 minutes");
    expect(formatFollowDuration(10)).toBe("10 minutes");
    expect(formatFollowDuration(1)).toBe("1 minute");
  });
});

describe("chat rules", () => {
  // xqc's chatroom on 2026-10-05: followers_mode with following_min_duration 5760.
  const xqc = { ...OPEN_CHAT, followersOnly: { minFollowMinutes: 5760 } };

  it("decides whether the followers rule lets the user chat", () => {
    const now = 1_000_000_000;
    const oneMinute = { ...OPEN_CHAT, followersOnly: { minFollowMinutes: 1 } };
    expect(followGate(OPEN_CHAT, { following: false, followedAt: undefined }, now)).toEqual({ kind: "open" });
    expect(followGate(oneMinute, { following: false, followedAt: undefined }, now)).toEqual({ kind: "must_follow" });
    // Followed here 20 s ago: wait the remaining 40 s.
    expect(followGate(oneMinute, { following: true, followedAt: now - 20_000 }, now)).toEqual({ kind: "wait", until: now + 40_000 });
    expect(followGate(oneMinute, { following: true, followedAt: now - 61_000 }, now)).toEqual({ kind: "open" });
    // Follow date unknown (synced from Kick): assume it's old enough.
    expect(followGate(xqc, { following: true, followedAt: undefined }, now)).toEqual({ kind: "open" });
  });

  it("describes active rules", () => {
    expect(hasRestrictions(OPEN_CHAT)).toBe(false);
    expect(followersLabel(xqc)).toBe("Followers (4 days+)");
    expect(describeRules(xqc)).toEqual([]);
    expect(describeRules({ ...OPEN_CHAT, slowModeSeconds: 5, emotesOnly: true })).toEqual(["Emotes only", "Slow mode 5s"]);
  });

  it("explains a refusal with the most specific rule", () => {
    expect(explainRefusal(xqc)).toBe("This chat is for followers who have followed for at least 4 days.");
    expect(explainRefusal({ ...xqc, subscribersOnly: true })).toBe("Only subscribers can chat here.");
    expect(explainRefusal(OPEN_CHAT)).toMatch(/timed out or banned/);
  });
});
