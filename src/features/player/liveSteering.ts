import { useSettings } from "@/features/settings/settings";
import { reducerModeFor } from "./engineChoice";
import { LatencyReducer, ranDry, shouldChaseLatency, type ReducerSettings } from "./latencyReducer";
import { MpvEngine } from "./mpvEngine";
import type { PlaybackEngine } from "./playbackEngine";
import { PlayheadWatchdog } from "./playheadWatchdog";
import { reducerSettings, StreamFlow } from "./streamFlow";

const SAMPLE_MS = 250;
/** The recording lags live by about 10–30 s; a sped-up rewind that runs out of it closer than this goes live. */
const CATCH_UP_LIVE_S = 90;

/** What one tick measured and did. */
export interface SteeredTick {
  /** Milliseconds, monotonic. */
  now: number;
  /** The stream has played since steering began. */
  started: boolean;
  /** Seconds buffered ahead of the playhead, undefined if unknown. */
  ahead: number | undefined;
  /** Media time (s) of the newest picture or sound; undefined while paused or behind live on purpose. */
  arrived: number | undefined;
  /** Seconds buffered ahead, smoothed. */
  latency: number | undefined;
  rate: number;
  limits: ReducerSettings;
  /** Whether playback is steered toward live at all. */
  chasing: boolean;
}

export interface SteeringOptions {
  slug: string;
  isKick: boolean;
  /** Playback speed while behind live on purpose; `onLive` when it is still set back at live, where the reducer owns the speed. */
  rewind?: { speed(): number; onLive(): void };
  /** Every tick, before anything moves the playhead. */
  onTick?(): void;
  /** The engine has sampled, and this tick goes on to steer. */
  onSampled?(started: boolean): void;
  onSteered(tick: SteeredTick): void;
}

export interface Steering {
  readonly reducer: LatencyReducer;
  readonly flow: StreamFlow;
  stop(): void;
}

/**
 * Four times a second: measures the buffer, steers playback toward the live edge (latency reducer) and nudges a stuck picture on.
 * `video` is the engine's <video>, null with the native player: mpv gets itself going after a stall (its `paused-for-cache` is the
 * "waiting" below), and a skip restarts its loader further on.
 */
export function steerLive(engine: PlaybackEngine, video: HTMLVideoElement | null, options: SteeringOptions): Steering {
  const { slug, isKick, rewind, onTick, onSampled, onSteered } = options;
  const reducer = new LatencyReducer(reducerModeFor(engine.kind));
  const flow = new StreamFlow(slug);
  const watchdog = new PlayheadWatchdog();
  let started = false;
  const offPlaying = engine.on("playing", () => {
    started = true;
  });
  // Only a buffer that ran dry calls for a bigger safety margin; a decoder stuck with data ahead is the watchdog's job.
  const offWaiting = engine.on("waiting", () => {
    const playhead = video ? video.currentTime : (engine.position ?? 0) / 1000;
    if (started && !video?.seeking && ranDry(engine.arrivedEnd, playhead)) reducer.onStall(performance.now());
  });
  const timer = setInterval(() => {
    onTick?.();
    const settings = useSettings.getState();
    const ahead = engine.bufferAhead();
    const playing = !engine.paused && !video?.seeking;
    const now = performance.now();
    if (video) {
      const nudge = watchdog.tick({ readyState: video.readyState, ahead, playing, now });
      if (nudge > 0) {
        video.currentTime += nudge;
        return;
      }
    }
    // The startup trim moved the playhead: `ahead` above predates the seek, so end this tick.
    if (engine.sample()) return;
    onSampled?.(started);
    // Behind live on purpose (rewound, or the recording): nothing to steer.
    const steer = !engine.timeshifted;
    const speed = rewind?.speed() ?? 1;
    if (steer && speed !== 1) rewind?.onLive();
    // Sped up to the end of the recording (it lags live): carry on from the live stream.
    if (!steer && speed > 1 && playing && ahead != null && ahead < 1 && (engine.behind ?? Infinity) < CATCH_UP_LIVE_S) {
      engine.returnToLive();
    }
    const arrived = steer && !engine.paused ? engine.arrivedEnd : undefined;
    flow.measure(now, arrived);
    const limits = reducerSettings(settings, flow);
    const out = reducer.tick({ ahead, playing: playing && steer, now, segmentDuration: engine.segmentDuration }, limits);
    // Twitch sends whole 2 s segments with no prefetch (stays at 1×); Kick chases continuously on Windows and with mpv; with
    // hls.js on Linux it is skip-only, rate stays 1× (every playbackRate write is a flushing GStreamer seek).
    const chasing = shouldChaseLatency(settings.latencyReducer, isKick);
    const rate = !steer ? speed : chasing ? out.rate : 1;
    if (chasing && out.skip > 0) {
      if (video) video.currentTime += out.skip;
      else if (engine instanceof MpvEngine) engine.skipAhead(out.skip);
    }
    if (engine.rate !== rate) engine.setRate(rate);
    onSteered({ now, started, ahead, arrived, latency: out.latency, rate, limits, chasing });
  }, SAMPLE_MS);
  return {
    reducer,
    flow,
    stop: () => {
      clearInterval(timer);
      offPlaying();
      offWaiting();
      engine.setRate(1);
    },
  };
}
