import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { platform } from "@/lib/platform";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useUi } from "./ui";

export const UI_SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;
export const TEXT_SCALES = [0.9, 1, 1.1, 1.2] as const;

/** Big Picture is read from across a room: everything is drawn this much larger on top of the UI scale, without touching it. */
const BIG_PICTURE_ZOOM = 1.25;

/** The webview's zoom (UI scale, and Big Picture's on top of it): how many window px one CSS px takes. */
export function webviewZoom(): number {
  return useSettings.getState().uiScale * (useUi.getState().bigPicture ? BIG_PICTURE_ZOOM : 1);
}

/** Applies UI scale (webview zoom), text size (root font-size) and the theme, that one once the stored settings are in (`booted`). Mount once. */
export function useAppearance(booted: boolean): void {
  const uiScale = useSettings((s) => s.uiScale);
  const textScale = useSettings((s) => s.textScale);
  const bigPicture = useUi((s) => s.bigPicture);

  useEffect(() => {
    document.documentElement.dataset.platform = platform;
  }, []);

  useEffect(() => {
    void getCurrentWebview()
      .setZoom(uiScale * (bigPicture ? BIG_PICTURE_ZOOM : 1))
      .catch(() => undefined);
  }, [uiScale, bigPicture]);

  useEffect(() => {
    document.documentElement.style.fontSize = textScale === 1 ? "" : `${16 * textScale}px`;
  }, [textScale]);

  const theme = useSettings((s) => s.theme);
  const themeSplash = useSettings((s) => s.themeSplash);
  const themeArt = useSettings((s) => s.themeArt);
  // Until the stored settings are in, the defaults would undo what index.html set from the last run.
  useEffect(() => {
    if (!booted) return;
    if (theme === "kick") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    // The night sky's, Ghost of Tsushima's and Metro 2039's panels turn see-through only while their picture is drawn behind them (index.css).
    const sky = (theme === "stargazing" || theme === "tsushima" || theme === "metro") && themeArt;
    if (sky) document.documentElement.dataset.sky = "";
    else delete document.documentElement.dataset.sky;
    // The SIDEKICK theme's own pointer (index.css).
    if (theme === "sidekick" && themeArt) document.documentElement.dataset.cursors = "";
    else delete document.documentElement.dataset.cursors;
    // The splash in index.html runs before the settings store is readable, so it reads this copy.
    try {
      // The language too, for the splash's line in the Doomsday theme.
      // `sky`: these two themes' splash shows their picture only while it is on in the app.
      localStorage.setItem(BOOT_THEME_KEY, JSON.stringify({ theme, splash: themeSplash, lang: document.documentElement.lang, sky }));
    } catch {
      // No storage: the next start shows the plain splash.
    }
  }, [booted, theme, themeSplash, themeArt]);
}

/** Read by the inline script in index.html; keep the two in step. */
const BOOT_THEME_KEY = "sidekick-boot-theme";

/** Ctrl + / Ctrl − step through the UI scales; 0 resets. */
export function stepUiScale(direction: -1 | 0 | 1): void {
  if (direction === 0) {
    updateSettings({ uiScale: 1 });
    return;
  }
  const current = useSettings.getState().uiScale;
  const next = direction > 0 ? UI_SCALES.find((s) => s > current + 0.001) : [...UI_SCALES].reverse().find((s) => s < current - 0.001);
  if (next !== undefined) updateSettings({ uiScale: next });
}
