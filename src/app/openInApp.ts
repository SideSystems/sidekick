import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";

/**
 * Links clicked outside the main window (SideChat, the popped-out chat): a channel opens in the main window, which comes up (or is
 * built again) for it, and a clip plays in a window of its own instead of an overlay squeezed into a chat.
 */

/** A Kick clip id, a Twitch one (`twitch:<slug>`) or a Medal one (`medal:<id>`). */
const CLIP_ID = /^(clip_[A-Za-z0-9]{10,40}|twitch:[A-Za-z0-9_-]{5,100}|medal:[A-Za-z0-9_-]{5,40})$/;

/** This window's label in the backend; outside Tauri (tests) it counts as the main one. */
export function windowLabel(): string {
  try {
    return getCurrentWindow().label;
  } catch {
    return "main";
  }
}

/** Whether this is the main SideKick window. */
export function isMainWindow(): boolean {
  return windowLabel() === "main";
}

/** Whether this window has a surface for the native player's video (`native_player::install` in the backend). */
export function mayHaveNativePlayers(): boolean {
  const label = windowLabel();
  return label === "main" || label === "clip" || label.startsWith("pip-");
}

/** The clip this window plays when it is the clip window (`?clip=<id>`), else null. */
export function clipWindowId(): string | null {
  const id = new URLSearchParams(window.location.search).get("clip");
  return id && CLIP_ID.test(id) ? id : null;
}

/** With `to`, the main window opens a recording of the channel from a second, its live stream rewound to a moment (ms), or its moderator dashboard. */
/** Resolves true once the main window has the channel to open. */
export function openChannelInMainWindow(
  slug: string,
  to?: { video: number; at: number | null } | { rewind: number } | { dashboard: true },
): Promise<boolean> {
  const video = to && "video" in to ? to : null;
  const at = video?.at == null ? null : Math.floor(video.at);
  const rewind = to && "rewind" in to ? Math.floor(to.rewind) : null;
  const dashboard = Boolean(to && "dashboard" in to);
  return call("app_open_channel", { slug, video: video?.video ?? null, at, rewind, dashboard }).then(
    () => true,
    (e) => {
      logInfo(`open channel: could not reach the main window: ${String(e)}`);
      return false;
    },
  );
}

/** Opens a Kick channel's moderator dashboard in the main SideKick window (bringing it up or building it if needed). */
export function openModDashboardInMainWindow(slug: string): Promise<boolean> {
  return openChannelInMainWindow(slug, { dashboard: true });
}

export function openClipWindow(id: string): void {
  void call("clip_window_open", { id }).catch((e) => logInfo(`clip window: could not open: ${String(e)}`));
}

/** For the main window: opens the channels other windows ask for, the one waiting since it started included (`atStart`). `tab`: in a new panel (the taskbar's jump list). */
export function watchOpenChannel(open: (slug: string, tab: boolean, atStart: boolean) => void): () => void {
  const take = (atStart: boolean) =>
    void call<{ target: string; tab: boolean } | null>("app_take_pending_channel")
      .then((pending) => pending && open(pending.target, pending.tab, atStart))
      .catch(() => undefined);
  let stopped = false;
  let unlisten: (() => void) | undefined;
  void listen("app://open-channel", () => take(false))
    .then((stop) => (stopped ? stop() : (unlisten = stop)))
    .catch(() => undefined);
  take(true);
  return () => {
    stopped = true;
    unlisten?.();
  };
}
