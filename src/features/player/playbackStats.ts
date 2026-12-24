import { create } from "zustand";
import { isMediaMuted, setMediaSound } from "./audioEnhancer";
import type { ReplayClock } from "./replayClock";
import type { StreamFlow } from "./streamFlow";

/** Smaller changes aren't published, so the badge doesn't re-render on noise. */
const MIN_CHANGE_S = 0.05;
const MIN_RATE_CHANGE = 0.005;

export interface PlaybackSample {
  /** Seconds buffered ahead of the playhead, averaged — the same measure as the Enhancer extension. */
  bufferLatency: number | null;
  /** Seconds behind what the broadcaster sent (server clock − frame timestamp). */
  endToEndLatency: number | null;
  playbackRate: number;
  /** Playback keeps running dry (a weak upload on the streamer's side): the latency target was raised to keep it smooth. */
  unstable: boolean;
  /** Up to this many buffered seconds count as close to live. */
  goodUpTo: number;
}

interface PlaybackStats extends PlaybackSample {
  jumpToLive: (() => void) | null;
  /** Drops the raised latency target so playback tries the normal one again. */
  resetStability: (() => void) | null;
  /** How the live stream arrives, for the graph. */
  flow: StreamFlow | null;
  /** The playing <video>, for effects outside the player (ambient glow). */
  video: HTMLVideoElement | null;
  /** The live player's clock, which a rewound chat replay follows (with or without a <video>). */
  clock: ReplayClock | null;
  /** Something else is playing sound over the stream (see duckLiveAudio); the player stays muted. */
  ducked: boolean;
  /** A full-screen announcement plays its own sound: every player is silent, those `ducked` leaves alone too. */
  silenced: boolean;
  /** The live player of `slug` is rewound: its chat replays what was said at `at()` (wall clock of the frame on screen, ms). */
  rewind: { slug: string; at(): number | null } | null;
}

/** Set when the live player goes back in time and cleared when it returns, not on every frame. */
export function publishRewind(rewind: PlaybackStats["rewind"]): void {
  usePlaybackStats.setState({ rewind });
}

let rewindRequest: { slug: string; wallMs: number; at: number } | null = null;

/** Asks the channel's live player to go back to `wallMs` (a clip's moment) once it plays with its recording. */
export function requestRewind(slug: string, wallMs: number): void {
  rewindRequest = { slug, wallMs, at: Date.now() };
}

/** The moment asked for this channel in the last minute, once. */
export function takeRewindRequest(slug: string): number | null {
  const request = rewindRequest;
  if (!request || request.slug !== slug) return null;
  rewindRequest = null;
  return Date.now() - request.at < 60_000 ? request.wallMs : null;
}

const EMPTY: PlaybackSample = { bufferLatency: null, endToEndLatency: null, playbackRate: 1, unstable: false, goodUpTo: 1 };

/** Published by the mounted player, read elsewhere (e.g. the chat header). */
export const usePlaybackStats = create<PlaybackStats>(() => ({
  ...EMPTY,
  jumpToLive: null,
  resetStability: null,
  flow: null,
  video: null,
  clock: null,
  ducked: false,
  silenced: false,
  rewind: null,
}));

function changed(a: number | null, b: number | null, epsilon: number): boolean {
  if (a === null || b === null) return a !== b;
  return Math.abs(a - b) >= epsilon;
}

export function publishSample(sample: PlaybackSample | null): void {
  const next = sample ?? EMPTY;
  const current = usePlaybackStats.getState();
  if (
    changed(next.bufferLatency, current.bufferLatency, MIN_CHANGE_S) ||
    changed(next.endToEndLatency, current.endToEndLatency, MIN_CHANGE_S) ||
    changed(next.playbackRate, current.playbackRate, MIN_RATE_CHANGE) ||
    changed(next.goodUpTo, current.goodUpTo, MIN_CHANGE_S) ||
    next.unstable !== current.unstable
  ) {
    usePlaybackStats.setState(next);
  }
}

export function publishJumpToLive(jumpToLive: (() => void) | null): void {
  usePlaybackStats.setState({ jumpToLive });
}

export function publishResetStability(resetStability: (() => void) | null): void {
  usePlaybackStats.setState({ resetStability });
}

export function publishFlow(flow: StreamFlow | null): void {
  usePlaybackStats.setState({ flow });
}

export function publishVideo(video: HTMLVideoElement | null): void {
  usePlaybackStats.setState({ video });
}

export function publishClock(clock: ReplayClock | null): void {
  usePlaybackStats.setState({ clock });
}

/** Silences every player, whatever its own sound is set to. Returns how to let them be heard again. */
export function silencePlayers(): () => void {
  usePlaybackStats.setState({ silenced: true });
  return () => usePlaybackStats.setState({ silenced: false });
}

let duckers = 0;
let mutedBeforeDuck: boolean | null = null;

/**
 * Mutes the live stream while something else plays sound over it (a clip
 * preview, an open clip). Counted, so overlapping users hand over without the
 * stream blipping back in between; the last release restores how it was.
 * Returns the release function. The live player applies `ducked` through its
 * engine's `setVolume` (the native player has no <video> published here).
 */
export function duckLiveAudio(): () => void {
  if (duckers++ === 0) {
    const video = usePlaybackStats.getState().video;
    mutedBeforeDuck = video ? isMediaMuted(video) : null;
    if (video) setMediaSound(video, { muted: true });
    usePlaybackStats.setState({ ducked: true });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--duckers > 0) return;
    const video = usePlaybackStats.getState().video;
    if (video && mutedBeforeDuck !== null) setMediaSound(video, { muted: mutedBeforeDuck });
    mutedBeforeDuck = null;
    usePlaybackStats.setState({ ducked: false });
  };
}
