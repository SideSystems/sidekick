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
 * Whether mpv could not open the address at all: it failed before it even knew the length, so it would most likely fail again.
 * One that had played gets mpv again.
 */
export function retryWithoutMpv(inMpv: boolean, media: Pick<MediaPlayer, "duration">): boolean {
  return inMpv && Number.isNaN(media.duration);
}

/**
 * Whether mpv may play `src` when it could not open those in `failed`: a fresh address gets it once more, as the old one may just
 * have run out. After that hls.js plays, since every look-up brings another address.
 */
export function mpvMayPlay(src: string, failed: readonly string[]): boolean {
  return failed.length < 2 && !failed.includes(src);
}
