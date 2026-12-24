import type { MediaPlayer } from "./mediaPlayer";

/**
 * "Try again": has a fresh address looked up first (a signed one runs out after about an hour), then opens the player again, with
 * the old address when there is no new one.
 */
export async function retryPlayback(refresh: (() => Promise<unknown>) | undefined, remount: () => void): Promise<void> {
  if (refresh) await refresh().catch(() => undefined);
  remount();
}

/**
 * Whether "Try again" leaves the recording to hls.js: mpv failed before it even knew the length, so it would most likely fail
 * again. One that had played gets mpv again.
 */
export function retryWithoutMpv(inMpv: boolean, media: Pick<MediaPlayer, "duration">): boolean {
  return inMpv && Number.isNaN(media.duration);
}
