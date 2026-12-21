import { describe, expect, it } from "vitest";
import { clampIndex, onboardingStepIds } from "./role";

const BASE = ["welcome", "role", "theme", "player", "chat", "emotes", "events", "people", "notifications", "gems", "accounts", "done"];

describe("onboardingStepIds", () => {
  it("keeps today's tour for viewers, with the question after the welcome", () => {
    expect(onboardingStepIds("viewer")).toEqual(BASE);
    expect(onboardingStepIds(null)).toEqual(BASE);
  });
  it("adds SideChat and SideKick Partner after the accounts for streamers", () => {
    expect(onboardingStepIds("streamer")).toEqual([...BASE.slice(0, -1), "sidechat", "partner", "done"]);
  });
});

describe("clampIndex", () => {
  it("keeps the index inside the steps", () => {
    expect(clampIndex(12, 11)).toBe(10);
    expect(clampIndex(-1, 11)).toBe(0);
    expect(clampIndex(3, 11)).toBe(3);
  });
});
