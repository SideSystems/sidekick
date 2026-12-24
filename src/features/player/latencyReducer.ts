/**
 * Latency reducer. "Latency" is the Enhancer extension's measure on kick.com —
 * seconds buffered ahead of the playhead — so the numbers are comparable.
 * Above `minThreshold` playback speeds up, linearly toward `maxRate` at
 * `maxThreshold`, like the extension; on top of that, for stability:
 * - the buffer is smoothed (EWMA), and catch-up has hysteresis and a rate
 *   ramp, so speed doesn't flap or jump audibly;
 * - a nearly empty buffer slows playback slightly instead of stalling;
 * - every stall adds a safety margin to both thresholds, which decays again
 *   while playback stays smooth (a fixed target fails on a jittery network);
 * - far behind, it skips ahead inside the buffer instead of catching up at
 *   1.1× for a minute.
 *
 * Dropped frames are deliberately not a signal: with a game in the foreground
 * most frames aren't presented, yet decoding and playback keep up fine.
 */

import { platform, type Platform } from "@/lib/platform";

export type ReducerMode = "continuous" | "seekOnly";

export interface ReducerSettings {
  minRate: number;
  maxRate: number;
  minThreshold: number;
  maxThreshold: number;
  /**
   * The thresholds follow the stream (see streamFlow.ts), which already accounts for stalls: no margin on top. Under `slowBelow`
   * seconds buffered, playback slows gradually down to `slowestRate`.
   */
  automatic?: { slowBelow: number; slowestRate: number };
}

/** Time constant of the buffer smoothing. */
const SMOOTHING_S = 1.5;
/** A change bigger than this (seek, rebuffer) restarts the smoothing. */
const RESET_JUMP_S = 2;
/** Catch-up stops this far below `minThreshold`, so it doesn't toggle at the edge. */
const HYSTERESIS_S = 0.25;
/** Rate changes at most this much per second (≈ 0.1 → 1.0 to 1.1 in a second). */
const RATE_STEP_PER_S = 0.1;
/** Below this many seconds buffered, play slightly slower to let the buffer refill. */
const LOW_BUFFER_S = 0.3;
const LOW_BUFFER_RATE = 0.95;
/** Each stall adds this much margin, up to the cap; it decays by one step per `MARGIN_DECAY_MS` without stalls. */
const STALL_MARGIN_S = 0.5;
const MAX_MARGIN_S = 2;
const MARGIN_DECAY_MS = 60_000;
/**
 * This many stalls within `UNSTABLE_WINDOW_MS` mean the stream itself arrives unevenly (a streamer with a weak upload), not a
 * one-off hiccup: the margin then jumps to `UNSTABLE_MARGIN_S` and stays there until a whole window passes without a stall.
 */
const UNSTABLE_STALLS = 3;
const UNSTABLE_WINDOW_MS = 5 * 60_000;
export const UNSTABLE_MARGIN_S = 3;
/** Further than this beyond `maxThreshold`, skip instead of speeding up. */
const SKIP_BEYOND_S = 4;
const SKIP_COOLDOWN_MS = 15_000;

/**
 * Seek-only tuning for Linux (WebKitGTK / GStreamer MSE). Every `video.playbackRate` write there is a flushing
 * GStreamer seek that blanks the picture until the next keyframe, so Linux never changes the rate and only ever
 * skips forward, rarely, once the full-cycle buffer trough (measured across a whole segment sawtooth) is far beyond
 * the landing headroom.
 */
const SEEK_ONLY_SMOOTHING_S = 3;
const SEEK_ONLY_RESET_JUMP_S = 6;
/** Skip only when the full-cycle trough exceeds the landing headroom by this much. */
const SEEK_ONLY_SKIP_BEYOND_S = 4;
const SEEK_ONLY_SKIP_COOLDOWN_MS = 60_000;
const SEEK_ONLY_DEFAULT_SEGMENT_S = 2;
const SEEK_ONLY_MAX_SEGMENT_S = 10;

/**
 * Safe buffered headroom on Linux (`progressive: false`): one full observed segment (2 s, 4.17 s, …) plus 1.0 s of
 * trough margin so seeking near the live edge does not starve while the next segment finishes encoding.
 */
const LINUX_MIN_LIVE_HEADROOM_S = 3.0;
const LINUX_HEADROOM_MARGIN_S = 1.0;

export function linuxLiveHeadroom(segmentDuration: number | null = null): number {
  const seg = segmentDuration !== null && Number.isFinite(segmentDuration) && segmentDuration > 0 ? Math.min(10, segmentDuration) : 2;
  return Math.max(LINUX_MIN_LIVE_HEADROOM_S, seg + LINUX_HEADROOM_MARGIN_S);
}

export interface ReducerInput {
  /** Seconds buffered ahead of the playhead, undefined if unknown. */
  ahead: number | undefined;
  /** False while paused or seeking: nothing is measured or steered. */
  playing: boolean;
  /** Milliseconds, monotonic. */
  now: number;
  /** Observed HLS segment duration in seconds (used in seekOnly mode to span a full sawtooth cycle). */
  segmentDuration?: number | null;
}

export interface ReducerOutput {
  /** Smoothed seconds buffered ahead (what the badge shows), or undefined. */
  latency: number | undefined;
  rate: number;
  /** Seconds to jump forward (stays inside the buffer), or 0. */
  skip: number;
}

export function targetPlaybackRate(latency: number | undefined, settings: ReducerSettings): number {
  const { minRate, maxRate, minThreshold, maxThreshold } = settings;
  if (latency === undefined || latency <= minThreshold) return 1;
  if (latency >= maxThreshold) return maxRate;
  return minRate + ((maxRate - minRate) * (latency - minThreshold)) / (maxThreshold - minThreshold);
}

export class LatencyReducer {
  private smoothed: number | undefined;
  private lastTick = 0;
  private rate = 1;
  private catchingUp = false;
  private margin = 0;
  private lastMarginChange = 0;
  private lastSkip = -Infinity;
  private samples: Array<{ t: number; ahead: number }> = [];
  private stalls: number[] = [];

  constructor(private readonly mode: ReducerMode = "continuous") {}

  /** Stalls keep coming (see `UNSTABLE_STALLS`): the thresholds are raised and the player can say why. */
  get unstable(): boolean {
    return this.stalls.length >= UNSTABLE_STALLS;
  }

  /** The user lets playback try the normal latency target again: forget the stalls and the margin they raised. */
  reset(): void {
    this.stalls = [];
    this.margin = 0;
  }

  private forgetOldStalls(now: number): void {
    this.stalls = this.stalls.filter((at) => now - at < UNSTABLE_WINDOW_MS);
  }

  /** Extra seconds currently added to both thresholds after stalls. */
  get safetyMargin(): number {
    return this.margin;
  }

  /** Playback ran dry (not a seek): be more conservative for a while. */
  onStall(now: number): void {
    this.forgetOldStalls(now);
    this.stalls.push(now);
    this.margin = Math.min(MAX_MARGIN_S, this.margin + STALL_MARGIN_S);
    if (this.unstable) this.margin = Math.max(this.margin, UNSTABLE_MARGIN_S);
    this.lastMarginChange = now;
    // seekOnly keeps the smoothed readout: whole-segment bursts must not snap it.
    if (this.mode === "continuous") this.smoothed = undefined;
  }

  tick(input: ReducerInput, settings: ReducerSettings): ReducerOutput {
    const { ahead, playing, now } = input;
    const dt = this.lastTick > 0 ? Math.max(0, Math.min(1, (now - this.lastTick) / 1000)) : 0;
    this.lastTick = now;
    this.forgetOldStalls(now);
    if (this.margin > 0 && !this.unstable && now - this.lastMarginChange >= MARGIN_DECAY_MS) {
      this.margin = Math.max(0, this.margin - STALL_MARGIN_S);
      this.lastMarginChange = now;
    }

    if (!playing || ahead === undefined || !Number.isFinite(ahead) || ahead < 0) {
      this.smoothed = undefined;
      this.catchingUp = false;
      this.rate = 1;
      this.samples = [];
      return { latency: undefined, rate: 1, skip: 0 };
    }

    const seekOnly = this.mode === "seekOnly";
    const smoothingS = seekOnly ? SEEK_ONLY_SMOOTHING_S : SMOOTHING_S;
    const resetJumpS = seekOnly ? SEEK_ONLY_RESET_JUMP_S : RESET_JUMP_S;

    if (this.smoothed === undefined || Math.abs(ahead - this.smoothed) > resetJumpS) {
      this.smoothed = ahead;
    } else {
      this.smoothed += (ahead - this.smoothed) * (1 - Math.exp(-dt / smoothingS));
    }
    const latency = this.smoothed;

    if (seekOnly) {
      const segDur = Math.max(
        SEEK_ONLY_DEFAULT_SEGMENT_S,
        Math.min(SEEK_ONLY_MAX_SEGMENT_S, input.segmentDuration ?? SEEK_ONLY_DEFAULT_SEGMENT_S),
      );
      const windowMs = Math.round((segDur + 1.5) * 1000);
      this.samples.push({ t: now, ahead });
      const cutoff = now - windowMs;
      while (this.samples.length > 1 && (this.samples[0]?.t ?? Infinity) < cutoff) this.samples.shift();
      const oldest = this.samples[0];
      const hasFullCycle = this.samples.length > 1 && oldest !== undefined && now - oldest.t >= segDur * 1000;
      let trough = ahead;
      for (const sample of this.samples) {
        if (sample.ahead < trough) trough = sample.ahead;
      }

      const headroom = linuxLiveHeadroom(segDur) + this.margin;
      if (hasFullCycle && trough > headroom + SEEK_ONLY_SKIP_BEYOND_S && now - this.lastSkip >= SEEK_ONLY_SKIP_COOLDOWN_MS) {
        const skip = ahead - headroom;
        if (skip > 0) {
          this.lastSkip = now;
          this.smoothed = undefined;
          this.samples = [];
          return { latency, rate: 1, skip };
        }
      }
      return { latency, rate: 1, skip: 0 };
    }

    const margin = settings.automatic ? 0 : this.margin;
    const min = settings.minThreshold + margin;
    const max = Math.max(min, settings.maxThreshold + margin);

    if (latency > max + SKIP_BEYOND_S && ahead > max && now - this.lastSkip >= SKIP_COOLDOWN_MS) {
      const skip = ahead - (min + max) / 2;
      this.lastSkip = now;
      this.smoothed = undefined;
      this.catchingUp = false;
      // Land between the thresholds: close to live, with buffer to spare.
      return { latency, rate: this.rate, skip };
    }

    if (latency > min) this.catchingUp = true;
    else if (latency < min - HYSTERESIS_S) this.catchingUp = false;

    let target = 1;
    const { automatic } = settings;
    if (automatic && ahead < automatic.slowBelow) {
      target = automatic.slowestRate + (1 - automatic.slowestRate) * (ahead / automatic.slowBelow);
    } else if (!automatic && ahead < LOW_BUFFER_S) target = LOW_BUFFER_RATE;
    else if (this.catchingUp) {
      target = Math.max(settings.minRate, targetPlaybackRate(latency, { ...settings, minThreshold: min, maxThreshold: max }));
    }

    const step = RATE_STEP_PER_S * dt;
    this.rate = target > this.rate ? Math.min(target, this.rate + step) : Math.max(target, this.rate - step);
    // The slowdown protects against a stall right now: apply it at once. The way back up is gradual.
    if (target < 1 && target < this.rate) this.rate = target;
    return { latency, rate: this.rate, skip: 0 };
  }
}

/**
 * Whether live playback should chase the live edge (Kick only; Twitch sends whole 2 s segments with no prefetch).
 * Linux participates in seekOnly mode (rare skips, rate stays 1×) so WebKitGTK/GStreamer MSE gets no flushing rate writes.
 */
export function shouldChaseLatency(enabled: boolean, isKick: boolean, _p: Platform = platform): boolean {
  return enabled && isKick;
}

/** A "waiting" with less than this left to play means the network fell behind (not a decoder hiccup). */
const RAN_DRY_S = 0.5;

/** Whether playback stopped because nothing newer arrived. Before a hole it stops too, but what lies behind it has arrived. */
export function ranDry(arrivedEnd: number | undefined, playhead: number): boolean {
  return arrivedEnd === undefined || arrivedEnd - playhead < RAN_DRY_S;
}

/** Holes up to this long don't stop playback: hls.js steps over them (its `maxBufferHole`). */
const SMALL_HOLE_S = 0.1;
/** On a buffer-empty stall the playhead often overshoots the buffer's end by ~10–20 ms. */
const OVERSHOOT_S = 0.5;

/** Seconds that can play without a break from the playhead on (a hole ends them); undefined if the playhead is outside what's buffered. */
export function bufferAhead(video: HTMLVideoElement): number | undefined {
  const { buffered, currentTime } = video;
  let end: number | undefined;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) > Math.max(currentTime, end ?? 0) + SMALL_HOLE_S) break;
    end = buffered.end(i);
  }
  if (end === undefined) return undefined;
  const diff = end - currentTime;
  // 0, so a playhead just past the end isn't misread as paused.
  return diff >= 0 ? diff : diff > -OVERSHOOT_S ? 0 : undefined;
}
