import type { Settings } from "@/features/settings/settings";
import { loopJump, type LoopRange } from "./mediaLoop";
import type { MediaEvent, MediaPlayer } from "./mediaPlayer";
import type { NativeAudioShape } from "./mpvEngine";
import { NativePlayerHandle, type HeardPlayer, type NativeStatePayload } from "./nativePlayerHandle";
import type { Quality, QualityPreference } from "./playbackEngine";
import { END_MARGIN_SECONDS } from "./resumePosition";

export type VideoFit = Settings["videoFit"];

export interface MpvMediaOptions {
  src: string;
  /** Seconds. */
  startAt: number;
  preference: QualityPreference;
  /** Empty when there is nothing to choose from. */
  onQualities(list: Quality[]): void;
  onLevel(level: number): void;
  /** The native player can't go on; a recording that can't be played is an `error` event instead. */
  onFatal(): void;
}

/** `HTMLMediaElement`'s HAVE_CURRENT_DATA and HAVE_ENOUGH_DATA. */
const HAVE_CURRENT_DATA = 2;
const HAVE_ENOUGH_DATA = 4;

/** A seek has arrived once the frame on screen is this close to its target. */
const SEEK_ARRIVED_S = 1;
/** mpv is where the seek took it when it has not been seeking for this long after the command, however far that seems. */
const SEEK_SETTLE_MS = 1_000;
/** mpv repeats a part by itself; this far past its end it was sent elsewhere. */
const LOOP_LATE_S = 0.5;

/** The backend's answer to an address it does not open (`open_file` in player/file.rs). */
const NOT_ALLOWED = "invalid recording URL";

/**
 * A recording played by the native player (libmpv, Linux only) behind the interface of a `<video>`. What the page sets (pause,
 * volume, rate, the target of a seek) holds at once and is never read back from mpv, whose states come a moment later.
 */
export class MpvMedia implements MediaPlayer, HeardPlayer {
  private readonly handle = new NativePlayerHandle();
  private readonly listeners = new Map<MediaEvent, Map<() => void, { once: boolean }>>();
  private readonly options: MpvMediaOptions;
  private destroyed = false;
  /** Failed or fatal: this player plays nothing more. */
  private over = false;
  /** The backend has the file (mpv may still be opening it), so it takes commands about it. */
  private opened = false;
  /** Play as soon as it is opened. */
  private autoplay = true;

  /** The last state. */
  private state: NativeStatePayload | null = null;
  private preference: QualityPreference;
  private variant: number | null = null;
  private time: number;
  /** Where a seek under way goes. */
  private target: number | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private length = NaN;
  private bufferedRange: { start: number; end: number } | null = null;
  /** Frames can move: it is where it should be and has data. */
  private ready = false;
  private atEnd = false;
  private isPaused = true;
  private level = 1;
  private isMuted = false;
  private rate = 1;
  private loop: LoopRange = null;

  constructor(options: MpvMediaOptions) {
    this.options = options;
    this.preference = options.preference;
    this.time = options.startAt;
    const { handle } = this;
    handle.on("state", (payload) => this.onState(payload));
    handle.on("qualities", ({ qualities }) => {
      if (!this.destroyed) this.options.onQualities(qualities);
    });
    // Only once per file, so a second time at the end is read from the state. A seek away from the end makes it old news.
    handle.on("ended", () => {
      if (this.target === null && this.loop === null) this.reachEnd();
    });
    handle.on("failed", () => this.fail());
    handle.on("fatal", () => this.giveUp());
    handle.ready.then(
      () => this.open(),
      () => this.giveUp(),
    );
  }

  /** The player's ID in the backend, for its video hole. */
  get player(): number {
    return this.handle.id;
  }

  private get dead(): boolean {
    return this.destroyed || this.over;
  }

  private open(): void {
    if (this.dead) return;
    const startS = this.target ?? this.time;
    const { preference, rate } = this;
    this.handle
      .send("open_file", {
        url: this.options.src,
        startS,
        preference: preferenceHeight(preference),
        volume: this.level * 100,
        muted: this.isMuted,
        rate,
      })
      .then(
        () => {
          if (this.dead) return;
          this.opened = true;
          // What changed meanwhile; the backend would have dropped it.
          if (this.rate !== rate) this.send("set", { rate: this.rate });
          if (this.target !== null && this.target !== startS) this.sendSeek(this.target);
          if (this.preference !== preference) this.sendQuality();
          if (!this.autoplay) this.send("set", { paused: true });
          else if (this.isPaused) this.startPlaying();
        },
        (error: unknown) => {
          if (error instanceof Error && error.message === NOT_ALLOWED) this.fail();
          else this.giveUp();
        },
      );
  }

  private send(command: string, args: Record<string, unknown>): void {
    if (!this.dead) this.handle.send(command, args).catch(() => undefined);
  }

  /** The recording can't be played. The position stays where it was, for the next try. */
  private fail(): void {
    if (this.dead) return;
    // After a refused command the file may play on, and nothing could stop it behind the error.
    if (this.opened) this.send("set", { paused: true });
    this.stop();
    this.fire("error");
  }

  private giveUp(): void {
    if (this.dead) return;
    this.stop();
    this.options.onFatal();
  }

  private stop(): void {
    this.over = true;
    clearTimeout(this.settleTimer);
  }

  private onState(next: NativeStatePayload): void {
    if (this.dead) return;
    this.state = next;
    if (next.variant !== null && next.variant !== this.variant) {
      this.variant = next.variant;
      this.options.onLevel(next.variant);
    }
    if (next.duration !== null && next.duration > 0 && next.duration !== this.length) {
      const first = Number.isNaN(this.length);
      this.length = next.duration;
      this.fire("durationchange");
      if (first) this.fire("loadedmetadata");
    }
    // Seeking, or opening the file (again, for another quality): what was known holds until it is there.
    if (next.timePos === null || next.seeking === true) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
      return;
    }
    if (this.target === null) this.follow(next.timePos);
    else if (next.eofReached !== true && Math.abs(next.timePos - this.target) <= SEEK_ARRIVED_S) this.arrive(next.timePos);
    // From before the seek, or mpv went elsewhere.
    else this.settleTimer ??= setTimeout(this.settle, SEEK_SETTLE_MS);
  }

  private readonly settle = (): void => {
    this.settleTimer = undefined;
    const { state, target } = this;
    if (this.dead || target === null || !state || state.timePos === null || state.seeking === true) return;
    // An end past the target is from before the seek.
    if (state.eofReached === true && state.timePos > target + SEEK_ARRIVED_S) this.state = { ...state, eofReached: false };
    // Seeks are exact, and the time of a state may be a moment older than the rest of it.
    this.arrive(target);
  };

  /** The seek is over, at `time`. */
  private arrive(time: number): void {
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    this.target = null;
    this.time = time;
    this.fire("timeupdate");
    this.fire("seeked");
    // A listener may have sent it elsewhere.
    if (this.target !== null || this.dead) return;
    // mpv pauses at the end by itself, which may have been just before the seek away from there.
    if (this.state?.paused && !this.isPaused && this.state.eofReached !== true) this.send("set", { paused: false });
    this.follow(time);
  }

  /** Takes over what the last state says of the playback at `time`. */
  private follow(time: number): void {
    const { state } = this;
    if (!state) return;
    const moved = time !== this.time;
    const end = time + (state.bufferAheadS ?? 0);
    const loaded = end !== this.bufferedRange?.end;
    this.time = time;
    this.bufferedRange = { start: time, end };
    if (moved) this.fire("timeupdate");
    if (loaded) this.fire("progress");
    if (this.target !== null) return;
    if (state.eofReached === true) this.reachEnd();
    else this.stayInLoop(LOOP_LATE_S);
    if (this.target === null) this.setReady(state.pausedForCache !== true);
  }

  private setReady(ready: boolean): void {
    if (this.ready === ready) return;
    this.ready = ready;
    if (ready) this.fire("canplay");
    if (!this.isPaused) this.fire(ready ? "playing" : "waiting");
  }

  private reachEnd(): void {
    if (this.atEnd || this.dead) return;
    // mpv also calls it the end when the connection is lost for good. Playing on would start over and lose the spot.
    if (this.time < this.length - END_MARGIN_SECONDS) {
      this.fail();
      return;
    }
    if (this.loop !== null) {
      this.currentTime = this.loop === "all" ? 0 : this.loop.startS;
      return;
    }
    this.atEnd = true;
    if (!this.isPaused) {
      this.isPaused = true;
      this.fire("pause");
    }
    this.fire("ended");
  }

  private startPlaying(): void {
    this.isPaused = false;
    this.fire("play");
    // A listener may have paused it again.
    if (!this.isPaused) this.fire(this.ready ? "playing" : "waiting");
  }

  play(): Promise<void> {
    if (this.dead) return Promise.resolve();
    this.autoplay = true;
    if (this.atEnd) this.currentTime = typeof this.loop === "object" && this.loop ? this.loop.startS : 0;
    if (this.opened) this.send("set", { paused: false });
    if (this.isPaused) this.startPlaying();
    this.stayInLoop();
    return Promise.resolve();
  }

  pause(): void {
    if (this.dead) return;
    this.autoplay = false;
    if (this.isPaused) return;
    this.isPaused = true;
    if (this.opened) this.send("set", { paused: true });
    this.fire("pause");
  }

  get paused(): boolean {
    return this.isPaused;
  }

  /** Whether what plays in its place is to stay paused, also when that was asked for while it opens. */
  get staysPaused(): boolean {
    return this.opened ? this.isPaused : !this.autoplay;
  }

  get currentTime(): number {
    return this.target ?? this.time;
  }

  set currentTime(seconds: number) {
    const target = Math.max(0, Math.min(Number.isNaN(this.length) ? Infinity : this.length, seconds));
    if (!Number.isFinite(target)) return;
    if (this.dead) {
      this.target = null;
      this.time = target;
      return;
    }
    this.atEnd = false;
    this.target = target;
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    if (this.opened) this.sendSeek(target);
    this.fire("seeking");
    this.setReady(false);
  }

  private sendSeek(target: number): void {
    this.handle.send("seek", { seconds: target }).then(
      () => {
        // In case no state follows.
        if (!this.dead && this.target === target) this.settleTimer ??= setTimeout(this.settle, SEEK_SETTLE_MS);
      },
      () => {
        if (this.dead || this.target !== target) return;
        const at = this.state?.timePos ?? null;
        // While the file opens a seek loads it again, so there is nothing left to play.
        if (at === null) this.fail();
        else this.arrive(at);
      },
    );
  }

  get duration(): number {
    return this.length;
  }

  get readyState(): number {
    if (Number.isNaN(this.length)) return 0;
    // Never only HAVE_METADATA: the time is never a stand-in, also when it is 0 (see `lastSpot`).
    return this.ready ? HAVE_ENOUGH_DATA : HAVE_CURRENT_DATA;
  }

  get buffered(): MediaPlayer["buffered"] {
    const range = this.bufferedRange;
    return { length: range ? 1 : 0, start: () => range?.start ?? 0, end: () => range?.end ?? 0 };
  }

  get volume(): number {
    return this.level;
  }

  set volume(volume: number) {
    const level = Math.min(1, Math.max(0, volume));
    if (level === this.level) return;
    this.level = level;
    // Kept by the backend, so it can be sent anytime; the mute too.
    this.send("set", { volume: level * 100 });
    this.fire("volumechange");
  }

  get muted(): boolean {
    return this.isMuted;
  }

  set muted(muted: boolean) {
    if (muted === this.isMuted) return;
    this.isMuted = muted;
    this.send("set", { muted });
    this.fire("volumechange");
  }

  get playbackRate(): number {
    return this.rate;
  }

  set playbackRate(rate: number) {
    if (rate === this.rate) return;
    this.rate = rate;
    if (this.opened) this.send("set", { rate });
  }

  setPreference(preference: QualityPreference): void {
    this.preference = preference;
    if (this.opened) this.sendQuality();
  }

  private sendQuality(): void {
    if (this.dead) return;
    this.handle.send("set_quality", { preference: preferenceHeight(this.preference), audioOnlyHeight: null }).catch(() => this.fail());
  }

  /** What it repeats. Kept by the backend, so it can be set anytime. */
  setLoop(range: LoopRange): void {
    if (JSON.stringify(range) === JSON.stringify(this.loop)) return;
    this.loop = range;
    this.send("set_loop", { range });
    this.stayInLoop();
  }

  /** mpv repeats a part only once it is in it: playing on outside, it goes to its start. */
  private stayInLoop(pastEnd = 0): void {
    if (this.dead || this.loop === null || this.loop === "all" || this.isPaused) return;
    const { currentTime, duration, paused } = this;
    const start = loopJump({ currentTime, duration, paused, ended: false }, this.loop, pastEnd);
    if (start !== null) this.currentTime = start;
  }

  /** How the picture fills the player's box. */
  setFit(fit: VideoFit): void {
    this.send("set", { fit });
  }

  /** The sound enhancer's filter chain in mpv (`null`: off). */
  setAudio(shape: NativeAudioShape | null): void {
    this.send("set_audio", { audio: shape });
  }

  async lastSeconds(seconds: number): Promise<Uint8Array> {
    return new Uint8Array(await this.handle.send<ArrayBuffer>("heard", { seconds }));
  }

  addEventListener(type: MediaEvent, cb: () => void, options?: { once?: boolean }): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Map()));
    if (!set.has(cb)) set.set(cb, { once: options?.once ?? false });
  }

  removeEventListener(type: MediaEvent, cb: () => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  private fire(event: MediaEvent): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const [cb, entry] of [...set]) {
      // Removed by a listener before it.
      if (set.get(cb) !== entry) continue;
      if (entry.once) set.delete(cb);
      cb();
    }
  }

  /** Closes the player, also while it opens. The position can still be read. */
  destroy(): void {
    if (this.destroyed) return;
    this.stop();
    this.destroyed = true;
    for (const set of this.listeners.values()) set.clear();
    this.handle.destroy();
  }
}

function preferenceHeight(preference: QualityPreference): number | null {
  return preference === "auto" ? null : preference;
}
