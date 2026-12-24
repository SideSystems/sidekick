import { call } from "@/lib/ipc";
import { platform as currentPlatform, type Platform } from "@/lib/platform";
import type { ReducerMode } from "./latencyReducer";

export type EngineKind = "hls" | "mpv";
export type VideoEngineSetting = "native" | "webkit";

/**
 * Which engine plays a live stream in the main player: the native one (libmpv, Linux only) for Kick when it can run and the
 * setting allows it; hls.js in a `<video>` everywhere else (Twitch, Windows, no libmpv).
 */
export function chooseEngine(o: {
  platform: Platform;
  isKick: boolean;
  nativeAvailable: boolean;
  setting: VideoEngineSetting;
}): EngineKind {
  return o.platform === "linux" && o.isKick && o.nativeAvailable && o.setting === "native" ? "mpv" : "hls";
}

/** Which engine plays finite media: as for a live stream, with `native` for a source mpv may open. */
export function chooseMediaKind({
  native,
  ...o
}: {
  platform: Platform;
  native: boolean;
  nativeAvailable: boolean;
  setting: VideoEngineSetting;
}): EngineKind {
  return chooseEngine({ ...o, isKick: native });
}

/**
 * How the latency reducer steers each engine. hls.js on Linux/macOS only skips (rate stays 1×): each `playbackRate` write is a flushing
 * MSE seek in WebKit's media stack. mpv changes its speed without a flush, so it catches up continuously like WebView2 does.
 */
export function reducerModeFor(kind: EngineKind, p: Platform = currentPlatform): ReducerMode {
  if (kind === "mpv") return "continuous";
  return p === "linux" || p === "macos" ? "seekOnly" : "continuous";
}

/** Only a `true` is kept: a window that starts hidden says false until it is first shown (no GL context before that). */
const known = { one: false, many: false };
/** The native player failed to start in this app session (e.g. no GL render context): hls.js from now on. */
let failed = false;

/**
 * Whether the native player can play right now (libmpv loaded and its render context created). `many`: beside other native players,
 * as a multistream's tiles do, which not every way of drawing keeps up with.
 */
export async function nativePlayerAvailable(many = false): Promise<boolean> {
  const which = many ? "many" : "one";
  if (failed) return false;
  if (known[which]) return true;
  const available = await call<boolean>(many ? "native_player_many" : "native_player_available").catch(() => false);
  if (available && !failed) known[which] = true;
  return available && !failed;
}

/** Whether native players can play beside each other, as far as `nativePlayerAvailable(true)` has found out. */
export function nativePlayersSideBySide(): boolean {
  return known.many;
}

/** The native player hit a fatal error: the rest of this session plays through hls.js. */
export function markNativePlayerFailed(): void {
  failed = true;
  known.one = known.many = false;
}

/**
 * The engine right away when it doesn't wait on the backend's (async) answer, else null. Off Linux, for Twitch or with the
 * setting on WebKit it is "hls" without asking anything. `many` as in `nativePlayerAvailable`.
 */
export function engineKnownNow({
  many = false,
  ...o
}: {
  platform: Platform;
  isKick: boolean;
  setting: VideoEngineSetting;
  many?: boolean;
}): EngineKind | null {
  if (failed || chooseEngine({ ...o, nativeAvailable: true }) === "hls") return "hls";
  return known[many ? "many" : "one"] ? "mpv" : null;
}
