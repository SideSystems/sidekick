/**
 * How evenly a live stream arrives, and how much buffer that calls for.
 *
 * The end of the buffer normally moves forward one second per second. When the streamer's upload (or the network) falters it
 * lags, then catches up in a burst. The buffer has to bridge the worst lag, so the latency target follows from it: near zero for
 * a steady stream, seconds for a shaky one. Measured on the newest video or sound that arrived, so playback speed,
 * skips and holes in the picture don't disturb it.
 */

import type { Settings } from "@/features/settings/settings";
import { platform, type Platform } from "@/lib/platform";
import type { ReducerSettings } from "./latencyReducer";

/** A hiccup is remembered this long; a weak upload falters every 10 to 60 s. */
const WINDOW_MS = 120_000;
/** Too little seen to judge before this; a channel's last known need (or `START_NEED_S`) applies. */
const WARMUP_MS = 10_000;
const START_NEED_S = 0.75;
/** A dropout longer than this can't be hidden by any buffer worth its delay. */
const MAX_NEED_S = 4;
/** The stream arriving this much earlier than ever before means loading was still catching up: what came before doesn't count. */
const CATCH_UP_S = 0.3;
/** The buffer's end moving back further than this is another timeline (reload), not a quality switch refilling. */
const NEW_TIMELINE_S = 5;
/** Catch-up speed is reached this far above the target. */
const FULL_SPEED_ABOVE_S = 1;
/** Below this share of the target, playback slows down to stretch what's left. */
const SLOW_BELOW = 0.8;
/** And only this far below it: catching up ends 0.25 s under the target, and the two must not take turns. */
const SLOW_GAP_S = 0.35;
const SLOWEST_RATE = 0.8;

const HISTORY_MS = 60_000;
const MAX_REMEMBERED = 200;
/** Each channel's need when it last played, for this app session. */
const remembered = new Map<string, number>();

export interface FlowPoint {
  /** Milliseconds, monotonic. */
  at: number;
  /** Seconds of video that arrived since the previous point. */
  arrived: number;
  /** Seconds buffered ahead of the playhead. */
  ahead: number;
}

export class StreamFlow {
  private lags: Array<{ at: number; lag: number }> = [];
  private end: number | null = null;
  private lastArrived = 0;
  /** The last minute, for the graph. Changed in place: read it on a timer. */
  readonly history: FlowPoint[] = [];

  constructor(private readonly channel: string) {}

  /** `end`: media time (s) of the newest picture or sound that arrived, or undefined while paused or rewound. */
  measure(now: number, end: number | undefined): void {
    if (end === undefined || !Number.isFinite(end)) {
      this.restart();
      return;
    }
    if (this.end !== null && end < this.end - NEW_TIMELINE_S) this.restart();
    this.lastArrived = this.end === null ? 0 : Math.max(0, end - this.end);
    this.end = Math.max(end, this.end ?? end);
    const lag = now / 1000 - this.end;
    if (this.lags.length > 0 && lag < Math.min(...this.lags.map((s) => s.lag)) - CATCH_UP_S) this.lags = [];
    this.lags.push({ at: now, lag });
    while (this.lags[0] && this.lags[0].at < now - WINDOW_MS) this.lags.shift();
    if (this.warm) {
      remembered.delete(this.channel);
      remembered.set(this.channel, this.need);
      const oldest = remembered.keys().next();
      if (remembered.size > MAX_REMEMBERED && !oldest.done) remembered.delete(oldest.value);
    }
  }

  private restart(): void {
    this.lags = [];
    this.end = null;
    this.lastArrived = 0;
  }

  /** Enough was seen to judge the stream. */
  get warm(): boolean {
    const first = this.lags[0];
    const last = this.lags[this.lags.length - 1];
    return first !== undefined && last !== undefined && last.at - first.at >= WARMUP_MS;
  }

  /** Seconds of buffer, on average, that would have bridged the worst lag of the last two minutes. */
  get need(): number {
    if (!this.warm) return remembered.get(this.channel) ?? START_NEED_S;
    let sum = 0;
    let worst = -Infinity;
    for (const { lag } of this.lags) {
      sum += lag;
      worst = Math.max(worst, lag);
    }
    return Math.min(MAX_NEED_S, worst - sum / this.lags.length);
  }

  /** Forgets what was measured, so playback tries to get closer to live again. */
  forget(): void {
    remembered.delete(this.channel);
    this.restart();
  }

  record(point: Omit<FlowPoint, "arrived">): void {
    this.history.push({ ...point, arrived: this.lastArrived });
    while (this.history[0] && this.history[0].at < point.at - HISTORY_MS) this.history.shift();
  }
}

/** Bars are this long: shorter ones would show the buffer's own steps, not the stream. */
const BAR_MS = 2_000;

/** How fast video arrived (1 = real time) in each complete `BAR_MS` of the history. */
export function arrivalBars(points: readonly FlowPoint[]): Array<{ from: number; to: number; speed: number }> {
  const bars = new Map<number, number>();
  for (const { at, arrived } of points) {
    const from = Math.floor(at / BAR_MS) * BAR_MS;
    bars.set(from, (bars.get(from) ?? 0) + arrived);
  }
  // The newest one is still filling.
  return [...bars].slice(0, -1).map(([from, arrived]) => ({ from, to: from + BAR_MS, speed: arrived / (BAR_MS / 1000) }));
}

/** A stream arriving below this share of real time, over the whole history, can't keep up at all. */
const SLOW_STREAM = 0.95;
const SLOW_STREAM_MIN_MS = 30_000;
const UNEVEN_NEED_S = 1;

/** `unstable`: playback keeps running dry, which is all there is to go by on Linux. */
export function flowVerdict(flow: StreamFlow, unstable = false, p: Platform = platform): "measuring" | "steady" | "uneven" | "slow" {
  const judged = canFollowStream(p) ? measuredVerdict(flow) : "steady";
  return unstable && judged !== "slow" ? "uneven" : judged;
}

function measuredVerdict(flow: StreamFlow): ReturnType<typeof flowVerdict> {
  const first = flow.history[0];
  const last = flow.history[flow.history.length - 1];
  if (!flow.warm || !first || !last) return "measuring";
  const span = last.at - first.at;
  const arrived = flow.history.reduce((sum, p) => sum + p.arrived, -first.arrived);
  if (span >= SLOW_STREAM_MIN_MS && arrived < (span / 1000) * SLOW_STREAM) return "slow";
  return flow.need > UNEVEN_NEED_S ? "uneven" : "steady";
}

type LatencySettings = Pick<
  Settings,
  "latencyAuto" | "latencyReserve" | "reducerMinRate" | "reducerMaxRate" | "reducerMinThreshold" | "reducerMaxThreshold"
>;

/**
 * Linux keeps its own steering: WebKitGTK can't take speed changes (skips only), and mpv reports its buffer too coarsely to judge
 * the stream by.
 */
export function canFollowStream(p: Platform = platform): boolean {
  return p !== "linux";
}

/** What the latency reducer steers by: thresholds that follow the stream plus the user's reserve, or the user's own numbers. */
export function reducerSettings(settings: LatencySettings, flow: StreamFlow, p: Platform = platform): ReducerSettings {
  const rates = { minRate: settings.reducerMinRate, maxRate: settings.reducerMaxRate };
  if (!settings.latencyAuto || !canFollowStream(p))
    return { ...rates, minThreshold: settings.reducerMinThreshold, maxThreshold: settings.reducerMaxThreshold };
  const target = flow.need + settings.latencyReserve;
  return {
    ...rates,
    minThreshold: target,
    maxThreshold: target + FULL_SPEED_ABOVE_S,
    automatic: { slowBelow: Math.max(0.1, Math.min(target * SLOW_BELOW, target - SLOW_GAP_S)), slowestRate: SLOWEST_RATE },
  };
}
