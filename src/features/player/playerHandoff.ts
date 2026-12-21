import type { PlaybackEngine } from "./playbackEngine";

/**
 * Hands the live player on without stopping it: a channel dropped onto the stream makes a multistream, and the stream that was
 * playing goes on in its tile instead of loading again. The leaving player parks its <video> (still playing, still in the page)
 * and its engine here; the tile for the same channel takes them over.
 *
 * The native player (mpv, Linux) has no <video> a tile could take: it is held instead, still playing, until the tile's own video
 * plays (or a timeout), and only then closed, so the sound goes on without a gap. Its picture is hidden meanwhile (see NativePlayer).
 */

/** A parked player nobody takes over is let go after this long. */
const HOLD_MS = 5_000;

type Parked = { key: string; engine: PlaybackEngine; video: HTMLVideoElement; timer: ReturnType<typeof setTimeout> };

let wanted: string | null = null;
let parked: Parked | null = null;

/** Out of sight but in the page, and laid out, so the video plays on (a detached or hidden one would pause or stop drawing). */
let parking: HTMLDivElement | null = null;

function parkingSpot(): HTMLDivElement {
  if (!parking) {
    parking = document.createElement("div");
    parking.setAttribute("aria-hidden", "true");
    parking.style.cssText = "position:fixed;left:-10000px;top:0;width:640px;height:360px;overflow:hidden;pointer-events:none;opacity:0";
  }
  if (!parking.isConnected) document.body.appendChild(parking);
  return parking;
}

/** The next time the player of this channel leaves, it is to go on in the multistream. */
export function requestHandoff(key: string): void {
  wanted = key.toLowerCase();
}

/**
 * Called by a leaving player before its elements leave the page: true when it was asked to go on in the multistream and has been
 * parked (the caller must then not destroy its engine).
 */
export function parkPlayer(key: string, engine: PlaybackEngine, video: HTMLVideoElement): boolean {
  // A native player can't go on in a tile: it is held instead (`holdUntilTilePlays`), so the request is left for that.
  if (engine.kind === "mpv" || wanted !== key.toLowerCase()) return false;
  wanted = null;
  release();
  parkingSpot().appendChild(video);
  parked = { key: key.toLowerCase(), engine, video, timer: setTimeout(release, HOLD_MS) };
  return true;
}

type Adopted = { engine: PlaybackEngine; video: HTMLVideoElement };
/** What was taken last, given again for a moment: React's development mode runs a new component's setup twice. */
let taken: { key: string; player: Adopted; at: number } | null = null;
const RETAKE_MS = 1_000;

/** The parked player of this channel, taken over by the caller; null when there is none. */
export function adoptPlayer(key: string): Adopted | null {
  const name = key.toLowerCase();
  if (taken?.key === name && performance.now() - taken.at < RETAKE_MS) return taken.player;
  if (parked?.key !== name) return null;
  clearTimeout(parked.timer);
  const player = { engine: parked.engine, video: parked.video };
  parked = null;
  const entry = { key: name, player, at: performance.now() };
  taken = entry;
  // Only needed for development mode's second setup: let go of the engine and video afterwards.
  setTimeout(() => {
    if (taken === entry) taken = null;
  }, RETAKE_MS);
  return player;
}

const dropping = new Map<PlaybackEngine, ReturnType<typeof setTimeout>>();

/** Destroys a taken-over engine a moment later, unless it is kept again first (development mode's second setup). */
export function destroySoon(engine: PlaybackEngine): void {
  dropping.set(
    engine,
    setTimeout(() => {
      dropping.delete(engine);
      if (taken?.player.engine === engine) taken = null;
      engine.destroy();
    }, 0),
  );
}

/** Keeps an engine that `destroySoon` was about to destroy. */
export function keepEngine(engine: PlaybackEngine): void {
  clearTimeout(dropping.get(engine));
  dropping.delete(engine);
}

function release(): void {
  if (!parked) return;
  clearTimeout(parked.timer);
  parked.engine.destroy();
  parked.video.remove();
  parked = null;
}

/** The tile's own video playing, by channel: what a held native player waits for. */
const tileWaiters = new Map<string, Set<() => void>>();

/** Called by a multistream tile when its own video plays: a native player held for it can close now. */
export function markTilePlaying(key: string): void {
  const waiting = tileWaiters.get(key.toLowerCase());
  if (!waiting) return;
  tileWaiters.delete(key.toLowerCase());
  for (const resolve of waiting) resolve();
}

/** Resolves when the tile of this channel plays (`markTilePlaying`), or after `timeoutMs` whatever happened. */
export function whenTilePlaying(key: string, timeoutMs = 8_000): Promise<void> {
  const name = key.toLowerCase();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      tileWaiters.get(name)?.delete(done);
      if (tileWaiters.get(name)?.size === 0) tileWaiters.delete(name);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    const waiting = tileWaiters.get(name) ?? new Set();
    waiting.add(done);
    tileWaiters.set(name, waiting);
  });
}

/** The native player held for a tile. One at most: there is only one native player, and tiles never use it. */
let held: PlaybackEngine | null = null;

/**
 * Called by a leaving native player (instead of `parkPlayer`): true when it was asked to go on in the multistream; it then keeps
 * playing until the tile of its channel plays, and is closed here (the caller must not destroy it).
 */
export function holdUntilTilePlays(key: string, engine: PlaybackEngine): boolean {
  if (wanted !== key.toLowerCase()) return false;
  wanted = null;
  releaseHeldPlayer();
  held = engine;
  void whenTilePlaying(key).then(() => {
    // Closed already when another native player opened since: closing again would stop that one (close has no session).
    if (held !== engine) return;
    held = null;
    engine.destroy();
  });
  return true;
}

/** Closes a held native player at once; called before a new one opens, so a late close can't stop the new one. */
export function releaseHeldPlayer(): void {
  const engine = held;
  held = null;
  engine?.destroy();
}

/** Channels whose player plays in the native player right now (they hand over without a glide). */
const native = new Map<string, number>();

/** A player of this channel plays in the native player until the returned function is called. */
export function registerNativePlayer(key: string): () => void {
  const name = key.toLowerCase();
  native.set(name, (native.get(name) ?? 0) + 1);
  return () => {
    const count = (native.get(name) ?? 1) - 1;
    if (count > 0) native.set(name, count);
    else native.delete(name);
  };
}

/** Whether this channel's player plays in the native player (no <video> that could glide into its tile). */
export function playsNatively(key: string): boolean {
  return native.has(key.toLowerCase());
}
