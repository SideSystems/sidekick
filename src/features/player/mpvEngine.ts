import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { call } from "@/lib/ipc";
import { fetchMasterPlaylist } from "@/kick/unofficial/webChannel";
import { endToEndLatency, serverClockOffset } from "./hlsEngine";
import type { EngineHandlers, PlaybackEngine, PlaybackEvent, PlaybackMode, Quality, QualityPreference } from "./playbackEngine";

/** `native-player://state`: mpv's observed properties (null while mpv doesn't know one) plus the loader's timeline. */
export interface NativeStatePayload {
  paused: boolean | null;
  pausedForCache: boolean | null;
  timePos: number | null;
  demuxerCacheDuration: number | null;
  speed: number | null;
  /** mpv's scale, 0–100. */
  volume: number | null;
  mute: boolean | null;
  width: number | null;
  height: number | null;
  estimatedVfFps: number | null;
  frameDropCount: number | null;
  idleActive: boolean | null;
  eofReached: boolean | null;
  /** Wall clock (ms) of the frame on screen. */
  wallMs: number | null;
  /** Wall clock (ms) of the live playlist's end. */
  liveEdgeMs: number | null;
  /** Index into the qualities' `level`. */
  variant: number | null;
  bufferAheadS: number | null;
}

/** The enhancer as the backend builds mpv's `af` from it: shelves and compressor in dB (threshold 0 = no compressor). */
export interface NativeAudioShape {
  bass: number;
  treble: number;
  threshold: number;
  ratio: number;
  makeupDb: number;
}

/** What the engine knows of mpv's playback, folded from its state events. */
export interface MpvSnapshot {
  paused: boolean;
  /** mpv waits for data (`paused-for-cache`): the stall signal. */
  buffering: boolean;
  timePos: number | null;
  wallMs: number | null;
  liveEdgeMs: number | null;
  bufferAhead: number | null;
  variant: number | null;
  idle: boolean;
}

export const INITIAL_SNAPSHOT: MpvSnapshot = {
  paused: true,
  buffering: false,
  timePos: null,
  wallMs: null,
  liveEdgeMs: null,
  bufferAhead: null,
  variant: null,
  idle: true,
};

/**
 * The next snapshot. A flag mpv doesn't report right now keeps its last value, and so does the live edge (it is reset with each
 * loader session until the new one's first playlist); the playhead's own readings (time, wall clock, buffer) are taken as they are.
 */
export function mpvSnapshot(prev: MpvSnapshot, ev: NativeStatePayload): MpvSnapshot {
  return {
    paused: ev.paused ?? prev.paused,
    buffering: ev.pausedForCache ?? prev.buffering,
    timePos: ev.timePos,
    wallMs: ev.wallMs,
    liveEdgeMs: ev.liveEdgeMs ?? prev.liveEdgeMs,
    bufferAhead: ev.bufferAheadS,
    variant: ev.variant ?? prev.variant,
    idle: ev.idleActive ?? prev.idle,
  };
}

/** A frame is moving: not paused, not waiting for data, something loaded. */
function playing(s: MpvSnapshot): boolean {
  return !s.paused && !s.buffering && !s.idle && s.timePos !== null;
}

const EVENTS = {
  state: "native-player://state",
  qualities: "native-player://qualities",
  needsNewSource: "native-player://needs-new-source",
  ended: "native-player://ended",
  fatal: "native-player://fatal",
} as const;

/** Seeking to within this many seconds of the live edge just returns to live (as in `HlsEngine`). */
const AT_LIVE_S = 3;
/** A seek has arrived once the frame on screen is this close to its target. */
const SEEK_ARRIVED_MS = 4_000;
/** A seek target that playback never reaches stops being shown after this long. */
const SEEK_GIVE_UP_MS = 20_000;
/** A rewound player this close to where live plays counts as live again (the loader went back to live by itself). */
const BACK_AT_LIVE_S = 1.5;
/** Smoothing of the delay at the live edge (per sample, 4 samples a second), as in `HlsEngine`. */
const LIVE_DELAY_SMOOTHING = 0.05;
/** IVS segments; the loader doesn't report their duration. */
const SEGMENT_S = 2;

/**
 * The live stream played by the native player (libmpv under the transparent WebView, Linux only): the HLS loader and mpv run in
 * the backend, driven by the `native_player_*` commands; their state comes back as `native-player://` events.
 */
export class MpvEngine implements PlaybackEngine {
  readonly kind = "mpv";
  private snapshot: MpvSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Map<PlaybackEvent, Set<() => void>>();
  private readonly unlisten: Promise<UnlistenFn[]>;
  private disposed = false;
  private fatal = false;
  private opened = false;
  private qualities: Quality[] = [];
  private preference: QualityPreference;
  private audioOnly = false;
  private audioHeight = 160;
  private recordingUrl: string | null = null;
  private readonly lowLatency: boolean;
  /** The rate asked for last (mpv reports its speed only with the next state event); an open resets it to 1. */
  private wantedRate = 1;
  private volumeSent: { volume: number; muted: boolean } | null = null;
  /** Server clock minus local clock, from the master playlist's SERVER-TIME. */
  private clockOffsetMs: number | null = null;
  /** The user went back in time (the reducer must not undo it). */
  private rewound = false;
  private seekTarget: { wallMs: number; at: number } | null = null;
  /** Delay at the live edge (encoder, ingest, the loader's live offset): what "live" means for this stream, as in `HlsEngine`. */
  private liveDelayS: number | null = null;
  /** Without autoplay the first open is paused as soon as it's made (the backend's open always starts playing). */
  private pauseOnOpen: boolean;

  constructor(
    private handlers: EngineHandlers,
    options: { preference: QualityPreference; lowLatency: boolean; autoplay?: boolean },
  ) {
    this.preference = options.preference;
    this.lowLatency = options.lowLatency;
    this.pauseOnOpen = options.autoplay === false;
    const on = <T>(name: string, cb: (payload: T) => void) =>
      listen<T>(name, (event) => {
        if (!this.disposed) cb(event.payload);
      });
    const listening = Promise.allSettled([
      on<NativeStatePayload>(EVENTS.state, (payload) => this.onState(payload)),
      on<Quality[]>(EVENTS.qualities, (list) => {
        this.qualities = list;
        this.handlers.onQualities(list);
        if (this.snapshot.variant !== null) this.handlers.onLevelPlaying(this.snapshot.variant);
      }),
      on<null>(EVENTS.needsNewSource, () => this.handlers.onNeedsNewSource()),
      // The stream ended (offline): a fresh source either plays again or tells the player it's offline.
      on<null>(EVENTS.ended, () => this.handlers.onNeedsNewSource()),
      on<{ message: string }>(EVENTS.fatal, () => this.fail()),
    ]);
    // Without all its listeners a failed start would go unnoticed: fatal, and the ones that did subscribe are let go.
    this.unlisten = listening.then((results) => {
      const fns = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (fns.length < results.length) {
        fns.forEach((fn) => fn());
        throw new Error("native player events unavailable");
      }
      return fns;
    });
    this.unlisten.catch(() => this.fail());
  }

  private fail(): void {
    if (this.fatal || this.disposed) return;
    this.fatal = true;
    this.handlers.onFatal?.();
  }

  private onState(payload: NativeStatePayload): void {
    const prev = this.snapshot;
    const next = mpvSnapshot(prev, payload);
    this.snapshot = next;
    if (next.variant !== null && next.variant !== prev.variant) this.handlers.onLevelPlaying(next.variant);
    if (next.buffering && !prev.buffering) this.fire("waiting");
    if (next.paused && !prev.paused) this.fire("pause");
    if (next.timePos !== prev.timePos) this.fire("time");
    if (playing(next) && !playing(prev)) this.fire("playing");
  }

  private fire(event: PlaybackEvent): void {
    for (const cb of this.listeners.get(event) ?? []) cb();
  }

  private send(command: string, args?: Record<string, unknown>): void {
    void call(command, args).catch(() => undefined);
  }

  load(url: string): void {
    this.opened = true;
    this.wantedRate = 1;
    this.rewound = false;
    this.seekTarget = null;
    this.unlisten.then(
      () => {
        if (this.disposed) return;
        call("native_player_open", {
          url,
          lowLatency: this.lowLatency,
          preference: this.preferenceHeight(),
          audioOnlyHeight: this.audioOnly ? this.audioHeight : null,
          recordingUrl: this.recordingUrl,
        }).then(
          () => {
            // The backend's open sets pause=no; nothing can play before the loader's first segment, so this lands in time.
            if (this.pauseOnOpen && !this.disposed) this.pause();
            this.pauseOnOpen = false;
          },
          // Not a broken native player (that's `native-player://fatal`): e.g. a URL it can't use. Like a failed source.
          () => {
            if (!this.disposed) this.handlers.onNeedsNewSource();
          },
        );
      },
      () => undefined, // already fatal
    );
    // The server's clock, for the latency (local clocks can be seconds off). Kept across loads.
    void fetchMasterPlaylist(url).then(
      (master) => {
        const value = /#EXT-X-SESSION-DATA:[^\n]*DATA-ID="SERVER-TIME"[^\n]*VALUE="([^"]+)"/.exec(master)?.[1];
        this.clockOffsetMs = serverClockOffset(value, Date.now()) ?? this.clockOffsetMs;
      },
      () => undefined,
    );
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    void this.unlisten.then(
      (fns) => fns.forEach((fn) => fn()),
      () => undefined,
    );
    this.send("native_player_close");
  }

  rebind(handlers: EngineHandlers): void {
    this.handlers = handlers;
    if (this.qualities.length > 0) handlers.onQualities(this.qualities);
    if (this.snapshot.variant !== null) handlers.onLevelPlaying(this.snapshot.variant);
  }

  play(): Promise<void> {
    this.send("native_player_set", { paused: false });
    return Promise.resolve();
  }

  pause(): void {
    this.send("native_player_set", { paused: true });
  }

  get paused(): boolean {
    return this.snapshot.paused;
  }

  setVolume(volume: number, muted: boolean): void {
    const scaled = Math.min(100, Math.max(0, volume * 100));
    if (this.volumeSent?.volume === scaled && this.volumeSent.muted === muted) return;
    this.volumeSent = { volume: scaled, muted };
    this.send("native_player_set", { volume: scaled, muted });
  }

  /** The sound enhancer's filter chain in mpv (`null`: off). The backend keeps it for later opens, so it can be sent anytime. */
  setAudio(shape: NativeAudioShape | null): void {
    this.send("native_player_set_audio", { audio: shape });
  }

  setRate(rate: number): void {
    this.wantedRate = rate;
    this.send("native_player_set", { rate });
  }

  get rate(): number {
    return this.wantedRate;
  }

  bufferAhead(): number | undefined {
    return this.snapshot.bufferAhead ?? undefined;
  }

  get arrivedEnd(): number | undefined {
    const ahead = this.bufferAhead();
    return this.position !== null && ahead !== undefined ? this.position / 1000 + ahead : undefined;
  }

  /** Settles a pending seek; mpv moves the playhead itself, so this never does. */
  sample(): boolean {
    const target = this.seekTarget;
    const position = this.position;
    if (target) {
      const arrived = position !== null && Math.abs(position - target.wallMs) < SEEK_ARRIVED_MS;
      if (arrived || performance.now() - target.at > SEEK_GIVE_UP_MS) this.seekTarget = null;
    }
    // Learns the delay at the live edge while playing live; a rewound player that got back there (the loader went on from the
    // recording's end to live by itself) is live again.
    const latency = this.latency;
    if (latency === null) return false;
    if (!this.timeshifted && playing(this.snapshot)) {
      this.liveDelayS = this.liveDelayS === null ? latency : this.liveDelayS + (latency - this.liveDelayS) * LIVE_DELAY_SMOOTHING;
    } else if (this.rewound && !this.seekTarget && latency - (this.liveDelayS ?? 0) < BACK_AT_LIVE_S) {
      this.rewound = false;
    }
    return false;
  }

  on(event: PlaybackEvent, cb: () => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb);
    return () => {
      this.listeners.get(event)?.delete(cb);
    };
  }

  get mode(): PlaybackMode {
    return this.rewound ? "dvr" : "live";
  }

  get timeshifted(): boolean {
    return this.rewound || this.seekTarget !== null;
  }

  get displayPosition(): number {
    if (this.seekTarget) return this.seekTarget.wallMs;
    return this.timeshifted ? (this.position ?? this.liveEdge) : this.liveEdge;
  }

  private get serverNow(): number {
    return Date.now() + (this.clockOffsetMs ?? 0);
  }

  /** Wall clock of the frame playing at live (ms): server time minus the stream's delay at the live edge, as in `HlsEngine`. */
  get liveEdge(): number {
    return this.serverNow - (this.liveDelayS ?? 0) * 1000;
  }

  get latency(): number | null {
    const wall = this.snapshot.wallMs;
    return wall === null ? null : endToEndLatency(Date.now(), this.clockOffsetMs ?? 0, wall);
  }

  get behind(): number | null {
    if (!this.timeshifted) return 0;
    if (!this.seekTarget && this.position === null) return null;
    return Math.max(0, (this.liveEdge - this.displayPosition) / 1000);
  }

  get position(): number | null {
    return this.snapshot.wallMs;
  }

  get segmentDuration(): number | null {
    return SEGMENT_S;
  }

  get canRewind(): boolean {
    return this.snapshot.wallMs !== null && this.snapshot.liveEdgeMs !== null;
  }

  get recordingSource(): string | null {
    return this.recordingUrl;
  }

  get isLowLatency(): boolean {
    return this.lowLatency;
  }

  private preferenceHeight(): number | null {
    return this.preference === "auto" ? null : this.preference;
  }

  private sendQuality(): void {
    if (!this.opened) return;
    this.send("native_player_set_quality", {
      preference: this.preferenceHeight(),
      audioOnlyHeight: this.audioOnly ? this.audioHeight : null,
    });
  }

  setPreference(preference: QualityPreference): void {
    this.preference = preference;
    this.sendQuality();
  }

  setAudioOnly(audioOnly: boolean, height = this.audioHeight): void {
    if (this.audioOnly === audioOnly && this.audioHeight === height) return;
    this.audioOnly = audioOnly;
    this.audioHeight = height;
    this.sendQuality();
  }

  setRecording(url: string | null): void {
    if (url === this.recordingUrl) return;
    this.recordingUrl = url;
    if (this.opened) this.send("native_player_set_recording", { url });
  }

  seekBy(seconds: number): void {
    this.seekToWall(this.displayPosition + seconds * 1000);
  }

  seekToWall(wallMs: number): void {
    if (wallMs >= this.liveEdge - AT_LIVE_S * 1000) {
      this.returnToLive();
      return;
    }
    this.seekTarget = { wallMs, at: performance.now() };
    this.rewound = true;
    this.send("native_player_seek_wall", { wallMs: Math.round(wallMs) });
  }

  /**
   * The latency reducer's skip: `seconds` closer to live, without counting as a rewind. mpv has no buffer to seek inside here
   * (the loader feeds it a stream), so this restarts the loader at that moment.
   */
  skipAhead(seconds: number): void {
    const position = this.position;
    if (position === null) return;
    this.send("native_player_seek_wall", { wallMs: Math.round(position + seconds * 1000) });
  }

  returnToLive(): void {
    this.seekTarget = null;
    if (!this.rewound) return;
    this.rewound = false;
    this.send("native_player_go_live");
  }

  goLive(): void {
    this.seekTarget = null;
    this.rewound = false;
    this.send("native_player_go_live");
    this.send("native_player_set", { paused: false });
  }
}
