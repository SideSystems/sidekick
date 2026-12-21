import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { useSettings } from "@/features/settings/settings";

/**
 * SideChat: the streamer's own chat in a window of its own. The window reads the channel from the sign-in, never from its address,
 * so it can only ever show the signed-in user's chat.
 */

/** The query that makes a window SideChat (`index.html?sidechat=1`). */
export function isSideChatWindow(): boolean {
  return new URLSearchParams(window.location.search).get("sidechat") === "1";
}

export function openSideChat(): void {
  void call("sidechat_open", { onTop: useSettings.getState().sideChatOnTop }).catch((e) =>
    logInfo(`sidechat: could not open the window: ${String(e)}`),
  );
}

/** Brings up the main SideKick window (built again if SideChat has been the only one). */
export function openMainWindow(): void {
  void call("app_show_main").catch(() => undefined);
}

export function getStartWithSideChatOnly(): Promise<boolean> {
  return call<boolean>("sidechat_startup_only").catch(() => false);
}

export function setStartWithSideChatOnly(only: boolean): Promise<void> {
  return call<void>("sidechat_set_startup_only", { only });
}

export function setSideChatOnTop(onTop: boolean): void {
  void call("sidechat_set_on_top", { onTop }).catch(() => undefined);
}
