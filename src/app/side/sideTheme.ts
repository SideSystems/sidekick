import { useLayoutEffect } from "react";
import { SIDE_PANEL_WIDTH_RANGE, useSettings } from "@/features/settings/settings";

/** Whether the app wears the SIDEKICK theme, which has its own window: everything along the top, the channels on the left. */
export function useSideTheme(): boolean {
  return useSettings((s) => s.theme === "sidekick");
}

/** The panel has room for names here; beside a stream, the multistream or the mod dashboard it is a column of pictures. */
export function sidePanelRoomy(location: string): boolean {
  return location !== "/multi" && !/^\/[ct]\//.test(location);
}

/** The most of the window's width a chosen width takes: one chosen in a big window must not crowd out the page in a small one. */
const MAX_WIDTH_VW = 0.36;

/** The panel's width in px; `chosen` is the one the user dragged it to. */
export function sidePanelWidth(open: boolean, viewportWidth: number, chosen: number | null): number {
  if (!open) return 64;
  if (chosen === null) return Math.round(Math.min(336, Math.max(264, viewportWidth * 0.26)));
  const { min, max } = SIDE_PANEL_WIDTH_RANGE;
  return Math.round(Math.max(min, Math.min(chosen, max, viewportWidth * MAX_WIDTH_VW)));
}

/** Tells index.css whose channel is open, for the window's colour: Kick's or Twitch's. */
export function usePageTint(location: string): void {
  useLayoutEffect(() => {
    const on = location.startsWith("/t/") ? "twitch" : location.startsWith("/c/") ? "kick" : null;
    if (on) document.documentElement.dataset.on = on;
    else delete document.documentElement.dataset.on;
  }, [location]);
}
