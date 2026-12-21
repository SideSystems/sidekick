import { call } from "@/lib/ipc";

/**
 * Opens a link in the user's browser (or mail app). Goes through the backend instead of the opener plugin's `openUrl`: on
 * Linux the backend starts `xdg-open` with the host environment, which the AppImage's environment would make crash.
 * Only https and mailto links are opened.
 */
export async function openExternal(url: string): Promise<void> {
  await call("open_external", { url });
}

/**
 * Reveals a downloaded file in its folder. Goes through the backend instead of the opener plugin's `revealItemInDir`
 * so AppImage on Linux launches the host file manager with the host environment.
 */
export async function revealInFolder(path: string): Promise<void> {
  await call("reveal_in_folder", { path });
}
