export type MediaEvent =
  | "play"
  | "pause"
  | "playing"
  | "waiting"
  | "canplay"
  | "timeupdate"
  | "progress"
  | "seeking"
  | "seeked"
  | "loadedmetadata"
  | "durationchange"
  | "volumechange"
  | "ended"
  | "error";

/** What the player UI needs of a <video>, under the same names, so a <video> is one. */
export interface MediaPlayer {
  currentTime: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly readyState: number;
  readonly buffered: Pick<TimeRanges, "length" | "start" | "end">;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: MediaEvent, cb: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: MediaEvent, cb: () => void): void;
}

/**
 * Moves by `step` seconds within the recording. While it opens, its length is unknown and only the start is a limit; a `<video>`
 * says 0 then instead of where it is going to start, so there is nothing to step from.
 */
export function seekBy(media: MediaPlayer, step: number): void {
  const { currentTime, duration } = media;
  if (Number.isNaN(duration) && currentTime === 0) return;
  media.currentTime = Math.max(0, Math.min(duration || Infinity, currentTime + step));
}

// Checked by the compiler only.
void ((v: HTMLVideoElement): MediaPlayer => v);
