import type { MediaPlayer } from "@/features/player/mediaPlayer";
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

/** Plays what stands and pauses what plays, whoever stopped or started it: the media keys do too. */
export function togglePlayback(media: Pick<MediaPlayer, "paused" | "play" | "pause">): void {
  if (media.paused) void media.play().catch(() => undefined);
  else media.pause();
}

/** Tells whether the media stands whenever that changes. Its events come late, so what counts is how it is by then. */
export function followPause(
  media: Pick<MediaPlayer, "paused" | "addEventListener" | "removeEventListener">,
  onChange: (paused: boolean) => void,
): () => void {
  const tell = () => onChange(media.paused);
  media.addEventListener("play", tell);
  media.addEventListener("pause", tell);
  return () => {
    media.removeEventListener("play", tell);
    media.removeEventListener("pause", tell);
  };
}
