import { useLayoutEffect } from "react";
import { useSettings } from "@/features/settings/settings";

/** Whether the app wears the SIDEKICK theme, which has its own window: everything along the top, the channels on the left. */
export function useSideTheme(): boolean {
  return useSettings((s) => s.theme === "sidekick");
}

/** The panel has room for names here; beside a stream, the multistream or the mod dashboard it is a column of pictures. */
export function sidePanelRoomy(location: string): boolean {
  return location !== "/multi" && !/^\/[ct]\//.test(location);
}

/** The panel's width in px. */
export function sidePanelWidth(open: boolean, viewportWidth: number): number {
  return open ? Math.round(Math.min(336, Math.max(264, viewportWidth * 0.26))) : 64;
}

/** Tells index.css whose channel is open, for the window's colour: Kick's or Twitch's. */
export function usePageTint(location: string): void {
  useLayoutEffect(() => {
    const on = location.startsWith("/t/") ? "twitch" : location.startsWith("/c/") ? "kick" : null;
    if (on) document.documentElement.dataset.on = on;
    else delete document.documentElement.dataset.on;
  }, [location]);
}
