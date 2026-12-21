import { listen } from "@tauri-apps/api/event";
import { isChannelKey } from "@/lib/channelKey";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";

/**
 * The chat in a window of its own, for a streamer's second screen. The native side keeps the window and tells every
 * window which channel's chat is in it; meanwhile the main window shows a placeholder for that channel's chat.
 */

/** The channel this window shows the chat of when it is the popped-out chat (`?chat=<slug>`), else null. */
export function popoutChatSlug(): string | null {
  const slug = new URLSearchParams(window.location.search).get("chat");
  return slug && isChannelKey(slug.toLowerCase()) ? slug.toLowerCase() : null;
}

/** The channel whose chat is popped out (lowercase), or null. */
export const useChatPopout = create<{ slug: string | null }>(() => ({ slug: null }));

const setSlug = (slug: string | null) => useChatPopout.setState({ slug: slug?.toLowerCase() ?? null });

/** Keeps `useChatPopout` in step with the native side. */
export function watchChatPopout(): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;
  void listen<string | null>("chat-popout://changed", (event) => setSlug(event.payload))
    .then((stop) => (stopped ? stop() : (unlisten = stop)))
    .catch(() => undefined);
  void call<string | null>("chat_popout_slug")
    .then(setSlug)
    .catch(() => undefined);
  return () => {
    stopped = true;
    unlisten?.();
  };
}

export function openChatPopout(slug: string): void {
  logInfo(`chat: popped out ${slug}`);
  void call("chat_popout_open", { slug }).catch(() => undefined);
}

export function closeChatPopout(): void {
  logInfo("chat: popout closed");
  void call("chat_popout_close").catch(() => undefined);
}
