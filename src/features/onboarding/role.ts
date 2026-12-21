/** What the first-run tour asks right after the welcome. Kept only for the tour; nothing else needs it. */
export type Role = "viewer" | "streamer";

const BEFORE = ["welcome", "role", "theme", "player", "chat", "emotes", "events", "people", "notifications", "gems", "accounts"];

/** The tour's steps: streamers also learn about SideChat and SideKick Partner before the end. */
export function onboardingStepIds(role: Role | null): string[] {
  return [...BEFORE, ...(role === "streamer" ? ["sidechat", "partner"] : []), "done"];
}

/** An index that is still a step after the steps changed. */
export function clampIndex(index: number, length: number): number {
  return Math.min(Math.max(0, index), length - 1);
}
