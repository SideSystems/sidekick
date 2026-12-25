/**
 * What the player UI drives: one live stream played by some engine. `HlsEngine` plays it with hls.js in a `<video>`; others
 * (a native surface) play it without one, so consumers read playback state and control it through here, not the element.
 */

export interface Quality {
  /** Index of the rendition (hls.js level index). */
  level: number;
  height: number;
  label: string;
}

export type QualityPreference = "auto" | number;

export type PlaybackMode = "live" | "dvr";

export interface EngineHandlers {
  onQualities(qualities: Quality[]): void;
  /** The level actually playing (in auto mode this follows ABR). */
  onLevelPlaying(level: number): void;
  /** Unrecoverable in-place: the caller should refetch a fresh (re-signed) URL and `load` again. */
  onNeedsNewSource(): void;
  /** Twitch: whether the live playlist is in an ad break right now (called when it changes). */
  onAd?(playing: boolean): void;
  /** The engine can't play at all (e.g. a native player that failed to start): the caller should fall back to another. */
  onFatal?(): void;
  /** There is no room for another player of this kind: this one should play through another engine. */
  onRefused?(): void;
}

/** "time" fires as the playhead moves or a seek starts (a `<video>`'s `timeupdate` and `seeking`). */
export type PlaybackEvent = "playing" | "pause" | "waiting" | "time";

export interface PlaybackEngine {
  readonly kind: "hls" | "mpv";

  /** Plays the live stream from its edge. */
  load(url: string): void;
  destroy(): void;
  /** Its events go to `handlers` from now on; what it already knows (qualities, level playing) is told again. */
  rebind(handlers: EngineHandlers): void;

  play(): Promise<void>;
  pause(): void;
  readonly paused: boolean;
  /** `volume` 0..1. */
  setVolume(volume: number, muted: boolean): void;
  setRate(rate: number): void;
  readonly rate: number;
  /** Seconds that can play without a break from the playhead on; undefined if the playhead is outside what's buffered. */
  bufferAhead(): number | undefined;
  /** Media time (s) of the newest picture or sound that arrived, playable or not; undefined if unknown. */
  readonly arrivedEnd: number | undefined;
  /** Called a few times a second; true when it moved the playhead (the caller skips this tick's steering). */
  sample(): boolean;
  /** Subscribes to a playback event; returns the unsubscribe. */
  on(event: PlaybackEvent, cb: () => void): () => void;

  readonly mode: PlaybackMode;
  /** Watching behind live on purpose: playback must not be steered toward the edge. */
  readonly timeshifted: boolean;
  /** Where the seek bar and the time readout are (wall clock, ms). */
  readonly displayPosition: number;
  /** Wall clock of the newest frame that can be watched (ms). */
  readonly liveEdge: number;
  /** Seconds between what the broadcaster sent and what's on screen, or null. */
  readonly latency: number | null;
  /** Seconds behind the reachable live edge, or null if unknown. */
  readonly behind: number | null;
  /** Wall clock of the frame on screen (ms), or null. */
  readonly position: number | null;
  readonly segmentDuration: number | null;
  readonly canRewind: boolean;
  /** The recording of the ongoing broadcast, which the rewind bar can show pictures from. */
  readonly recordingSource: string | null;
  readonly isLowLatency: boolean;

  setPreference(preference: QualityPreference): void;
  setAudioOnly(audioOnly: boolean, height?: number): void;
  /** The recording of the ongoing broadcast, used to rewind past the live playlist. */
  setRecording(url: string | null): void;
  seekBy(seconds: number): void;
  seekToWall(wallMs: number): void;
  returnToLive(): void;
  goLive(): void;
}
