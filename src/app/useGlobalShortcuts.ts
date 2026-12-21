import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { leaveWindowFullscreen, windowKeptFullscreen } from "@/features/player/fullscreen";
import { CHAT_INPUT_ID } from "@/features/chat/ChatInput";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { stepUiScale } from "./appearance";
import { closeTab, cycleTab, newTab, useTabs } from "@/features/tabs/tabs";
import { setPaletteOpen, toggleTheater, useSettingsDialog, useUi } from "./ui";

async function setImmersive(immersive: boolean): Promise<void> {
  useUi.setState({ immersive });
  if (immersive) await getCurrentWindow().setFullscreen(true);
  else if (!windowKeptFullscreen()) await leaveWindowFullscreen();
}

/** Ctrl+1…7 open the sidebar's sections. */
const SECTION_KEYS: Record<string, string> = {
  "1": "/",
  "2": "/browse",
  "3": "/following",
  "4": "/multi",
  "5": "/events",
  "6": "/reels",
  "7": "/partners",
};

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Ctrl+K search, Ctrl+L chat, Ctrl +/−/0 UI scale, Ctrl+1…7 sections, Ctrl+T/W/Tab panels, Ctrl+B sidebar, Alt+←/→ back and forward,
 * T theatre, F11/Esc immersive.
 * (The player adds Space/M/F while it has focus. With the optional embed
 * player, its iframe swallows keys while focused.)
 */
export function useGlobalShortcuts(onStreamPage: boolean): void {
  const onStreamPageRef = useRef(onStreamPage);
  useEffect(() => {
    onStreamPageRef.current = onStreamPage;
  }, [onStreamPage]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { paletteOpen, immersive } = useUi.getState();
      const ctrl = event.ctrlKey && !event.altKey && !event.metaKey;
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey;

      if (ctrl && event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleBigPicture();
      } else if (ctrl && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(!paletteOpen);
      } else if (ctrl && !event.shiftKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        newTab();
      } else if (ctrl && !event.shiftKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        closeTab(useTabs.getState().active);
      } else if (event.ctrlKey && !event.altKey && event.key === "Tab") {
        event.preventDefault();
        cycleTab(event.shiftKey ? -1 : 1);
      } else if (ctrl && !event.shiftKey && SECTION_KEYS[event.key] !== undefined) {
        event.preventDefault();
        window.location.hash = SECTION_KEYS[event.key] ?? "/";
      } else if (ctrl && !event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        updateSettings({ sidebarExpanded: !useSettings.getState().sidebarExpanded });
      } else if (event.altKey && !event.ctrlKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && !isTyping(event.target)) {
        event.preventDefault();
        if (event.key === "ArrowLeft") history.back();
        else history.forward();
      } else if (ctrl && (event.key === "=" || event.key === "+" || event.key === "-" || event.key === "0")) {
        event.preventDefault();
        stepUiScale(event.key === "0" ? 0 : event.key === "-" ? -1 : 1);
      } else if (ctrl && event.key.toLowerCase() === "l") {
        const input = document.getElementById(CHAT_INPUT_ID);
        if (input) {
          event.preventDefault();
          input.focus();
        }
      } else if (
        plain &&
        event.key.toLowerCase() === "t" &&
        onStreamPageRef.current &&
        !paletteOpen &&
        useSettingsDialog.getState().tab === null &&
        !isTyping(event.target)
      ) {
        toggleTheater();
      } else if (event.key === "F11") {
        event.preventDefault();
        void setImmersive(!immersive);
      } else if (event.key === "Escape" && immersive && !paletteOpen) {
        void setImmersive(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
