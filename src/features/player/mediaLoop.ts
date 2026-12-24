import type { MediaPlayer } from "./mediaPlayer";

/** Seconds. */
export interface LoopPart {
  startS: number;
  endS: number;
}

/** What finite media repeats: nothing, all of it or a part; `native_player_set_loop`'s argument. */
export type LoopRange = null | "all" | LoopPart;

/** A seek to the start may arrive on the frame before it. */
const BEFORE_START_S = 0.5;

/**
 * Where to go for `part` to repeat; null while it plays inside, or is paused. `pastEnd`: seconds it may be past the end, for a
 * player that goes back by itself.
 */
export function loopJump(
  media: Pick<MediaPlayer, "currentTime" | "duration" | "paused"> & { ended: boolean },
  { startS, endS }: LoopPart,
  pastEnd = 0,
): number | null {
  // Nothing to go to: it would never arrive.
  if (startS >= media.duration) return null;
  if (media.ended) return startS;
  const outside = media.currentTime >= endS + pastEnd || media.currentTime < startS - BEFORE_START_S;
  return !media.paused && outside ? startS : null;
}

/** Repeats `part` in a `<video>` until the returned function is called; checked every frame, so the loop point is exact. */
export function keepInLoop(video: HTMLVideoElement, part: LoopPart): () => void {
  let id = 0;
  const tick = () => {
    const { ended } = video;
    const start = loopJump(video, part);
    if (start !== null) {
      video.currentTime = start;
      if (ended) void video.play().catch(() => undefined);
    }
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}
