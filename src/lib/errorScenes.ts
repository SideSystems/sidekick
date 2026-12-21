/** What the error pages say: a joke headline per kind of failure, chosen at random each time one is shown. */
export type SceneKind = "crash" | "not-found";

export const SCENE_TITLES: Readonly<Record<SceneKind, readonly string[]>> = {
  crash: [
    "Task failed successfully",
    "Well, that wasn't the plan",
    "The app has left the chat",
    "Skill issue (ours)",
    "This is fine. Everything is fine.",
    "SideKick tripped over its own cables",
    "That was not supposed to happen",
  ],
  "not-found": [
    "We looked everywhere",
    "Nobody home",
    "Chat, is this real?",
    "404: vibes not found",
    "Even the emotes can't find it",
    "Checked behind the couch too",
  ],
};

/** A smaller line under the headline: a jab at software that fails worse. */
export const SCENE_QUIPS: Readonly<Record<SceneKind, readonly string[]>> = {
  crash: [
    "Still crashing less than any Microslop app.",
    "Blue screen not included.",
    "At least it didn't ask you to update and restart first.",
    "No Copilot was consulted. Or needed.",
    "Windows Update would have taken longer to tell you this.",
    "Crashes less than your average Teams call.",
    "Fixed faster than a Windows 11 settings page loads.",
  ],
  "not-found": [
    "Not even Clippy could find it.",
    "Bing would have shown you an ad here.",
    "At least we admit when we find nothing, unlike Microslop Search.",
    "Searched faster than Windows Explorer, and still nothing.",
    "No, we won't suggest signing in with a Microsoft account.",
  ],
};

/** One of `items`; `random` is injectable so a test can pick a given one. */
export function pick<T>(items: readonly T[], random: () => number = Math.random): T {
  const item = items[Math.min(items.length - 1, Math.floor(random() * items.length))];
  if (item === undefined) throw new Error("nothing to pick from");
  return item;
}
