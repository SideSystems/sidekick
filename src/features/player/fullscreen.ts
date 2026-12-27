import { getCurrentWindow } from "@tauri-apps/api/window";
import { useUi } from "@/app/ui";
import { useSettings } from "@/features/settings/settings";
import { platform } from "@/lib/platform";

/**
 * Player fullscreen = element fullscreen inside a fullscreen window. Doing both
 * avoids depending on how the WebView maps element fullscreen to the window.
 */
/**
 * Leaving fullscreen puts the window back as it was, maximised or not. (A frameless window has no title bar to draw over the
 * app, so the old un-maximise and re-maximise is gone; it made the window jump. The taskbar strip a maximised frameless
 * window kept in fullscreen is fixed natively, see src-tauri/src/fullscreen_fix.rs.)
 */
let leaving: Promise<void> | null = null;

/** Whether something other than a video wants the window to stay fullscreen: F11 immersive, or Big Picture when set to fill the screen. */
export function windowKeptFullscreen(): boolean {
  const { immersive, bigPicture } = useUi.getState();
  return immersive || (bigPicture && useSettings.getState().bigPictureFullscreen);
}

export function leaveWindowFullscreen(): Promise<void> {
  // Esc fires both the toggle and the fullscreenchange path; run once.
  leaving ??= (async () => {
    const win = getCurrentWindow();
    if (!(await win.isFullscreen())) return;
    await win.setFullscreen(false);
  })().finally(() => {
    leaving = null;
  });
  return leaving;
}

export async function enterVideoFullscreen(element: HTMLElement): Promise<void> {
  if (platform === "macos") {
    // WKWebView's element fullscreen support is not reliable on macOS. Native
    // window fullscreen is the supported path here.
    await getCurrentWindow().setFullscreen(true);
    return;
  }
  await getCurrentWindow().setFullscreen(true);
  await element.requestFullscreen().catch(() => undefined);
}

export async function exitVideoFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  // Immersive mode (F11) and a fullscreen Big Picture own window fullscreen; leave it alone then.
  if (!windowKeptFullscreen()) await leaveWindowFullscreen();
}

/**
 * Leaves fullscreen so that a dialog over the page can be seen. On macOS a player covers the page for as long as the window is
 * fullscreen, whoever keeps it so, so F11 immersive ends too.
 */
export async function uncoverPage(): Promise<void> {
  if (platform !== "macos") return exitVideoFullscreen();
  useUi.setState({ immersive: false });
  await leaveWindowFullscreen();
}
