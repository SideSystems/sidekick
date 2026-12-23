import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSession } from "@/features/auth/session";
import { leaveWindowFullscreen, windowKeptFullscreen } from "@/features/player/fullscreen";
import { CHAT_INPUT_ID } from "@/features/chat/ChatInput";
import { ownSlugQuery } from "@/features/channel/useOwnSlug";
import { slugOf } from "@/lib/slug";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { updateSettings, useSettings } from "@/features/settings/settings";
import type { ChannelMe } from "@/kick/unofficial/kickEmotes";
import { stepUiScale } from "./appearance";
import { closeTab, cycleTab, newTab, useTabs } from "@/features/tabs/tabs";
import { comboOf, hotkeyPressed, typesText, type HotkeyId } from "./hotkeys";
import { setPaletteOpen, toggleTheater, useSettingsDialog, useUi } from "./ui";

async function setImmersive(immersive: boolean): Promise<void> {
  useUi.setState({ immersive });
  if (immersive) await getCurrentWindow().setFullscreen(true);
  else if (!windowKeptFullscreen()) await leaveWindowFullscreen();
}

/** The sidebar's sections. */
const PAGES: Partial<Record<HotkeyId, string>> = {
  home: "/",
  browse: "/browse",
  following: "/following",
  multi: "/multi",
  events: "/events",
  reels: "/reels",
  partners: "/partners",
};

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * The app's shortcuts (hotkeys.ts, changed in Settings) and the fixed ones: Ctrl+Tab panels, Ctrl +/−/0 UI scale, Esc leaves immersive.
 * The player listens for its own while it has focus or the pointer. With the optional embed player, its iframe swallows keys while
 * focused.
 */
export function useGlobalShortcuts(onStreamPage: boolean): void {
  const queryClient = useQueryClient();

  /** The dashboard of the channel on screen if the user moderates it, else their own; from a dashboard, back to its channel. */
  const toggleModDashboard = () => {
    const { user } = useSession.getState();
    if (!user || useUi.getState().bigPicture) return false;
    const [, slug, page] = /^#\/c\/([^/?]+)(?:\/([^/?]+))?/.exec(window.location.hash) ?? [];
    const moderates = slug !== undefined && queryClient.getQueryData<ChannelMe>(["channel-me", slug.toLowerCase()])?.moderator === true;
    if (page === "mod") window.location.hash = `/c/${slug}`;
    else if (moderates) window.location.hash = `/c/${slug}/mod`;
    else {
      const open = (own: string) => (window.location.hash = `/c/${own}/mod`);
      void queryClient.fetchQuery(ownSlugQuery(user.name)).then(
        (channel) => open(channel?.slug ?? slugOf(user.name)),
        () => open(slugOf(user.name)),
      );
    }
    return true;
  };

  /** False when the action has nothing to do here. */
  const run = (id: HotkeyId): boolean => {
    const page = PAGES[id];
    if (page !== undefined) {
      window.location.hash = page;
      return true;
    }
    switch (id) {
      case "search":
        setPaletteOpen(!useUi.getState().paletteOpen);
        return true;
      case "messageBox": {
        const input = document.getElementById(CHAT_INPUT_ID);
        input?.focus();
        return input !== null;
      }
      case "sidebar":
        updateSettings(
          useSettings.getState().theme === "sidekick"
            ? { sidePanelOpen: !useSettings.getState().sidePanelOpen }
            : { sidebarExpanded: !useSettings.getState().sidebarExpanded },
        );
        return true;
      case "immersive":
        void setImmersive(!useUi.getState().immersive);
        return true;
      case "bigPicture":
        toggleBigPicture();
        return true;
      case "newPanel":
        newTab();
        return true;
      case "closePanel":
        closeTab(useTabs.getState().active);
        return true;
      case "back":
        history.back();
        return true;
      case "forward":
        history.forward();
        return true;
      case "theater":
        if (onStreamPage) toggleTheater();
        return onStreamPage;
      case "modDashboard":
        return toggleModDashboard();
      default:
        // The player's own.
        return false;
    }
  };
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { paletteOpen, immersive } = useUi.getState();
      const keys = comboOf(event);
      if (keys === null) return;
      const id = hotkeyPressed(event);
      if (id) {
        const busy = paletteOpen || useSettingsDialog.getState().tab !== null || isTyping(event.target);
        if (typesText(keys) && busy) return;
        // Alt+←/→ move by words on some systems.
        if ((id === "back" || id === "forward") && isTyping(event.target)) return;
        // A held key acts once. The web view's own Ctrl and F keys (print, reload, find) never act for a shortcut.
        const acted = !event.repeat && runRef.current(id);
        if (acted || !typesText(keys)) event.preventDefault();
      } else if (event.ctrlKey && !event.altKey && event.key === "Tab") {
        event.preventDefault();
        cycleTab(event.shiftKey ? -1 : 1);
      } else if (keys === "Ctrl+0" || (event.ctrlKey && !event.altKey && /^[=+-]$/.test(event.key))) {
        event.preventDefault();
        stepUiScale(keys === "Ctrl+0" ? 0 : event.key === "-" ? -1 : 1);
      } else if (event.key === "Escape" && immersive && !paletteOpen) {
        void setImmersive(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
