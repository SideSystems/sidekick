/**
 * Unsticks a playhead that stops although the next seconds are buffered
 * (readyState < HAVE_FUTURE_DATA with a contiguous buffer). Chromium does
 * this now and then after the buffer is flushed (e.g. a quality switch).
 * hls.js only nudges across holes between buffered ranges, so without this
 * playback sat frozen for ~7 s, until the latency reducer skipped ahead.
 * A small seek forward makes the decoder start again.
 */

/** Stuck this long with data ahead before nudging. */
const STUCK_MS = 1_000;
/** At least this much must be buffered ahead, or it's an ordinary rebuffer. */
const MIN_AHEAD_S = 1;
const NUDGE_S = 0.1;
const HAVE_FUTURE_DATA = 3;

export interface WatchdogInput {
  readyState: number;
  /** Seconds buffered ahead of the playhead, undefined if unknown. */
  ahead: number | undefined;
  /** False while paused or seeking. */
  playing: boolean;
  /** Milliseconds, monotonic. */
  now: number;
}

export class PlayheadWatchdog {
  private stuckSince: number | null = null;

  /** Seconds to seek forward now, or 0. */
  tick({ readyState, ahead, playing, now }: WatchdogInput): number {
    const stuck = playing && readyState < HAVE_FUTURE_DATA && ahead !== undefined && ahead > MIN_AHEAD_S;
    if (!stuck) {
      this.stuckSince = null;
      return 0;
    }
    if (this.stuckSince === null) this.stuckSince = now;
    if (now - this.stuckSince < STUCK_MS) return 0;
    this.stuckSince = now; // Nudge again after another second if this one didn't help.
    return NUDGE_S;
  }
}
