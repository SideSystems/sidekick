import type { Settings } from "@/features/settings/settings";
import type { Phase, UpdateInfo } from "./updates";

/**
 * Whether the watcher should install the waiting update by itself: in automatic mode, while no stream is open, and only an update
 * this build can install (a build that is not an AppImage cannot replace itself, so it waits for the user to download it). Kept apart from `updates.ts`,
 * which pulls in the player, so it can be tested without a browser.
 */
export function shouldAutoInstall(s: { phase: Phase; info: UpdateInfo | null; mode: Settings["updateMode"]; watching: boolean }): boolean {
  return s.phase === "available" && !!s.info && !s.info.preview && s.info.installable && s.mode === "auto" && !s.watching;
}
