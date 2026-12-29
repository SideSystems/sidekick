import { create } from "zustand";
import { logInfo } from "@/lib/logger";

/** Ephemeral, app-wide UI state. Nothing here is persisted. */
interface UiState {
  paletteOpen: boolean;
  /** Theatre: on the stream page, hide app chrome so video + chat fill the window. */
  theater: boolean;
  /** F11: theatre in a fullscreen window. */
  immersive: boolean;
  /** Big Picture: the keyboard-driven, couch-friendly layout. Opt-in; see features/bigpicture. */
  bigPicture: boolean;
  /** The question that comes before Big Picture opens: in the window or fullscreen. */
  bigPictureChoice: boolean;
  /** Big Picture: the channel info (about, videos, clips) opened over the theatre. */
  channelInfo: boolean;
}

export const useUi = create<UiState>(() => ({
  paletteOpen: false,
  theater: false,
  immersive: false,
  bigPicture: false,
  bigPictureChoice: false,
  channelInfo: false,
}));

export function setPaletteOpen(open: boolean): void {
  useUi.setState({ paletteOpen: open });
}

export function toggleTheater(): void {
  useUi.setState((s) => ({ theater: !s.theater }));
}

/** Chrome is hidden in theatre/immersive, but only while a stream is on screen. */
export function useChromeHidden(onStreamPage: boolean): boolean {
  return useUi((s) => onStreamPage && (s.theater || s.immersive || s.bigPicture));
}

export function setChannelInfo(open: boolean): void {
  useUi.setState({ channelInfo: open });
}

/** The settings dialog: the open tab's id, or `null` while closed. `look`: Support shows the editor of the supporter's look. */
export const useSettingsDialog = create<{ tab: string | null; look: boolean }>(() => ({ tab: null, look: false }));

export function openSettings(tab = "general"): void {
  logInfo(`settings: opened ${tab}`);
  useSettingsDialog.setState({ tab, look: false });
}

export function openLookEditor(): void {
  openSettings("support");
  useSettingsDialog.setState({ look: true });
}

export function closeSettings(): void {
  useSettingsDialog.setState({ tab: null, look: false });
}
