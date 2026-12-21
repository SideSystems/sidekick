import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { saveSettingsNow, updateSettings } from "@/features/settings/settings";
import { flushActivity } from "@/features/wrapped/activity";
import { flushPersisted } from "@/lib/persist";

/** True while the main window is hidden in the tray: the app stops everything it is doing until it is shown again. */
export const useWindowHidden = create<{ hidden: boolean }>(() => ({ hidden: false }));

/** The "close SideKick?" question is on screen. */
export const useCloseDialog = create<{ open: boolean }>(() => ({ open: false }));

const quiet = () => undefined;

/**
 * Follows the native window: it hides into the tray and comes back, and its close button asks to be answered. Tells the native
 * side the page can ask only once it listens; before that (or when the page is gone) closing the window just quits.
 */
export function watchWindow(): () => void {
  let disposed = false;
  const unlisten: Array<() => void> = [];
  const on = (event: string, handler: () => void) => listen(event, handler).then((off) => (disposed ? off() : unlisten.push(off)), quiet);
  void Promise.all([
    on("window://hidden", () => {
      logInfo("window: hidden in the tray");
      useWindowHidden.setState({ hidden: true });
    }),
    on("window://shown", () => {
      logInfo("window: shown again");
      useWindowHidden.setState({ hidden: false });
    }),
    on("window://close-requested", () => useCloseDialog.setState({ open: true })),
  ]).then(() => !disposed && call("close_prompt_ready", { ready: true }).catch(quiet));
  return () => {
    disposed = true;
    unlisten.forEach((off) => off());
    void call("close_prompt_ready", { ready: false }).catch(quiet);
  };
}

/** Answers the close question: hide into the tray or quit, and keep that as the setting when asked to. */
export async function chooseClose(action: "tray" | "quit", remember: boolean): Promise<void> {
  useCloseDialog.setState({ open: false });
  if (remember) {
    updateSettings({ closeAction: action });
    // Quitting follows at once, so what was chosen has to be on disk first.
    await saveSettingsNow().catch(quiet);
  }
  // The last half minute of SideKick Wrapped counts would otherwise go with the app.
  if (action === "quit") await flushActivity().then(flushPersisted).catch(quiet);
  logInfo(`window: closing by choice (${action}${remember ? ", remembered" : ""})`);
  await call(action === "tray" ? "hide_to_tray" : "quit_app").catch(quiet);
}
