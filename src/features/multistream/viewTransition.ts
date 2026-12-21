import { platform, type Platform } from "@/lib/platform";

/**
 * Whether to animate multistream tile swaps / handoffs with `document.startViewTransition`.
 * On Linux (WebKitGTK / GstGL), snapshotting live hardware-decoded `<video>` elements during a view transition
 * triggers `MediaPlayerPrivateGStreamer::paint` inside `libgstgl`, crashing `WebKitWebProcess` (`SIGFPE`).
 */
export function shouldUseViewTransition(p: Platform = platform): boolean {
  return p !== "linux";
}

/** A view-transition name per stream (only letters, digits, - and _ are allowed in one): a tile, or the player that becomes it. */
export function tileTransitionName(key: string, p: Platform = platform): string | undefined {
  return shouldUseViewTransition(p) ? `multi-tile-${key.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}` : undefined;
}

/**
 * Runs a change of the page as a view transition (elements sharing a name glide between their places), or at once. `glide` false
 * runs it at once too: the native player (mpv) has no <video> that could glide into its tile.
 */
export function withViewTransition(change: () => void, p: Platform = platform, glide = true): void {
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!glide || !shouldUseViewTransition(p) || typeof document === "undefined" || !document.startViewTransition || reduced) change();
  else document.startViewTransition(change);
}
