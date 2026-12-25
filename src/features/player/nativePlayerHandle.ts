import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { windowLabel } from "@/app/openInApp";
import { call } from "@/lib/ipc";
import { logToFile } from "@/lib/logger";
import type { Quality } from "./playbackEngine";

/** `native-player://state`: mpv's observed properties (null while mpv doesn't know one) plus the loader's timeline. */
export interface NativeStatePayload {
  player: number;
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
  /** Seconds; null for a live stream while mpv has no estimate, and until a file is open. */
  duration: number | null;
  /** Also while a file starts playing. */
  seeking: boolean | null;
  /** Wall clock (ms) of the frame on screen. */
  wallMs: number | null;
  /** Wall clock (ms) of the live playlist's end. */
  liveEdgeMs: number | null;
  /** Index into the qualities' `level`. */
  variant: number | null;
  bufferAheadS: number | null;
}

/** The backend's `native-player://<name>` events; each names the player it is about. */
export interface NativeEvents {
  state: NativeStatePayload;
  qualities: { player: number; qualities: Quality[] };
  "needs-new-source": { player: number };
  /** Whether an ad is stitched into the stream: once when it loads, then on every change. */
  ad: { player: number; playing: boolean };
  ended: { player: number };
  /** The recording could not be opened or played. */
  failed: { player: number };
  /** The native player can't go on (no render context, the renderer stopped). */
  fatal: { player: number; message: string };
}

/** A player that can say what it just played. */
export interface HeardPlayer {
  /** Paused by choice. A player that is still opening is not, though nothing plays yet. */
  readonly staysPaused: boolean;
  /** Up to the last `seconds` of its sound, before volume and mute: 16 kHz mono 16-bit little-endian samples. */
  lastSeconds(seconds: number): Promise<Uint8Array>;
}

let nextId = 1;
/** Settled once the players of the page that was here before this load are closed; null until the first handle asks. */
let cleared: Promise<void> | null = null;

/** IDs start over with every page load, so nothing may be sent or heard before the old players are gone. */
function clearOldPlayers(): Promise<void> {
  cleared ??= call<void>("native_player_close_all").catch((error) => logToFile("warn", "native player: old players not closed:", error));
  return cleared;
}

/** `native_player_<command>` for `player`, once the previous page's players are closed. Commands keep the order they were sent in. */
export function sendToPlayer<T = void>(player: number, command: string, args?: Record<string, unknown>): Promise<T> {
  return clearOldPlayers().then(() => call<T>(`native_player_${command}`, { ...args, player }));
}

/**
 * One native player (mpv in the backend): its commands and its events, told apart from other players' by an ID the page chooses.
 * The first handle of a page load closes every player its window still has.
 */
export class NativePlayerHandle {
  /** Never 0, never used twice in a page load. */
  readonly id = nextId++;
  private readonly cleared = clearOldPlayers();
  private readonly subscriptions = new Set<Promise<UnlistenFn>>();
  private listening: Promise<void> = this.cleared;
  private destroyed = false;

  /**
   * Resolves when the previous page's players are closed and every `on` made so far hears its events: open the player after
   * that. Rejects when an event can't be subscribed to; the handle has then let go of the others.
   */
  get ready(): Promise<void> {
    return this.listening;
  }

  /** `native_player_<command>` for this player, in the order sent. Rejects when the backend refuses it, or after `destroy`. */
  send<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (this.destroyed) return Promise.reject(new Error("the native player is closed"));
    return sendToPlayer<T>(this.id, command, args);
  }

  /** Calls `cb` for this player's events until the returned function is called. */
  on<K extends keyof NativeEvents>(event: K, cb: (payload: NativeEvents[K]) => void): () => void {
    let active = true;
    const subscription = this.cleared.then(() =>
      listen<NativeEvents[K]>(
        `native-player://${event}`,
        ({ payload }) => {
          if (active && !this.destroyed && payload.player === this.id) cb(payload);
        },
        // Only what is sent to this window: another one's player may have the same ID.
        { target: windowLabel() },
      ),
    );
    this.subscriptions.add(subscription);
    this.listening = Promise.all([this.listening, subscription]).then(() => undefined);
    // Whoever awaits `ready` hears of it; a player that misses one kind of event is no use, so the others go too.
    this.listening.catch(() => this.unlisten());
    return () => {
      active = false;
      if (this.subscriptions.delete(subscription)) release(subscription);
    };
  }

  /** Removes the listeners and closes the player. */
  destroy(): void {
    if (this.destroyed) return;
    const closed = this.send("close");
    this.destroyed = true;
    this.unlisten();
    closed.catch(() => undefined);
  }

  private unlisten(): void {
    this.subscriptions.forEach(release);
    this.subscriptions.clear();
  }
}

function release(subscription: Promise<UnlistenFn>): void {
  void subscription.then(
    (unlisten) => unlisten(),
    () => undefined,
  );
}
