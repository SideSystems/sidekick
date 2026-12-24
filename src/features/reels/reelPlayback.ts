import type { FeedKind } from "./reelsFeed";

/** Where the viewer left each feed (the clip and the second in it), so coming back goes on from there. */
export const resume: Partial<Record<FeedKind, { clipId: string; time: number }>> = {};

/** The feed stands still when it has not scrolled for this long, where no `scrollend` says so. */
export const SETTLE_MS = 120;

/**
 * What a reel's player does. `active`: the reel in view. `settled`: the feed stands still; until then the clip's picture covers the
 * player, since mpv's would trail behind the scrolling page.
 */
export function reelWish({ active, settled, pausedByUser }: { active: boolean; settled: boolean; pausedByUser: boolean }): {
  play: boolean;
  shown: boolean;
} {
  return { play: active && !pausedByUser, shown: active && settled };
}
