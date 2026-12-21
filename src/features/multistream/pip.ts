import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { isChannelKey } from "@/lib/channelKey";

/**
 * Multistream picture in picture: any number of streams, each in a small window of its own above the others. The native side keeps the
 * windows and tells every window which streams are out; their tiles show a placeholder meanwhile.
 */

/** The channel this window plays when it is a stream window (`?pip=<slug>`), else null. */
export function pipWindowSlug(): string | null {
  const slug = new URLSearchParams(window.location.search).get("pip");
  return slug && isChannelKey(slug.toLowerCase()) ? slug.toLowerCase() : null;
}

/** The channels (lowercase) that play in a window of their own. */
export const usePip = create<{ slugs: readonly string[] }>(() => ({ slugs: [] }));

const setSlugs = (slugs: string[]) => usePip.setState({ slugs: slugs.map((s) => s.toLowerCase()) });

/** Keeps `usePip` in step with the native side. */
export function watchPip(): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;
  void listen<string[]>("pip://changed", (event) => setSlugs(event.payload))
    .then((stop) => (stopped ? stop() : (unlisten = stop)))
    .catch(() => undefined);
  void call<string[]>("pip_list")
    .then(setSlugs)
    .catch(() => undefined);
  return () => {
    stopped = true;
    unlisten?.();
  };
}

export function openPip(slug: string): void {
  logInfo(`multistream: ${slug} into its own window`);
  void call("pip_open", { slug }).catch(() => undefined);
}

export function closePip(slug: string): void {
  void call("pip_close", { slug }).catch(() => undefined);
}
