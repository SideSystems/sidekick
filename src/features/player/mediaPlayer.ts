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

// Checked by the compiler only.
void ((v: HTMLVideoElement): MediaPlayer => v);
