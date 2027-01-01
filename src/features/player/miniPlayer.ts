import { create } from "zustand";
import { DEFAULT_MINI_PLAYER_LAYOUT, updateSettings, useSettings } from "@/features/settings/settings";
import { nativePlayersSideBySide } from "./engineChoice";
import { playsNatively } from "./playerHandoff";
import { syncVideoHole } from "./videoHole";

/**
 * One live player in front for the whole app. The channel page offers a slot; leaving the page hands the player to the floating
 * mini player instead of destroying it, so the stream keeps playing without a reload.
 *
 * Each channel's player renders (via a portal) into its own node (`playerNodeFor`), which is physically moved between the slot and
 * the mini player. Moves happen synchronously and the node never leaves the document, so the <video> keeps playing.
 *
 * Panels (features/tabs) keep the players of the channels they show behind the one in front: they play on and are heard, as
 * a browser's background tabs are, and each can be muted (panelSound.ts).
 */
interface PlayerDock {
  /** The channel being played in front, or `null` when nothing plays there. */
  slug: string | null;
  /** The channel page's slot; `null` means the mini player shows it. */
  slot: HTMLElement | null;
  /** Players of channel panels behind the one in front, most recent first: playing on, unseen. */
  kept: string[];
}

/** Players kept behind the one in front: four channels play at most, as in a multistream; the one left longest ago stops. */
export const MAX_KEPT = 3;

export const usePlayerDock = create<PlayerDock>(() => ({ slug: null, slot: null, kept: [] }));

const nodes = new Map<string, HTMLDivElement>();

/** The node the player of `slug` renders into. */
export function playerNodeFor(slug: string): HTMLDivElement {
  let node = nodes.get(slug);
  if (!node) {
    node = document.createElement("div");
    node.style.cssText = "width:100%;height:100%";
    nodes.set(slug, node);
  }
  return node;
}

/** The node of the player in front (in the page's slot or the mini player), if one plays. */
export function frontPlayerNode(): HTMLDivElement | null {
  const { slug } = usePlayerDock.getState();
  return slug ? (nodes.get(slug) ?? null) : null;
}

/**
 * Lets go of the nodes of players that are neither in front nor kept. Read from the dock as it is now, not as the caller last
 * rendered it: a channel page opened at start docks its player (a layout effect) before the host's first effect runs.
 */
export function prunePlayerNodes(): void {
  const { slug: front, kept } = usePlayerDock.getState();
  const live = front ? [front, ...kept] : kept;
  for (const [slug, node] of nodes) {
    if (live.includes(slug)) continue;
    node.remove();
    nodes.delete(slug);
  }
}

let parking: HTMLElement | null = null;

/** Keeps a node in the document between a slot going away and the mini player mounting, and holds the kept ones. */
function park(node: HTMLElement): void {
  if (!parking) {
    parking = document.createElement("div");
    parking.setAttribute("aria-hidden", "true");
    parking.style.cssText = "position:fixed;left:-10000px;top:0;width:400px;height:225px;overflow:hidden";
    document.body.appendChild(parking);
  }
  parking.appendChild(node);
  syncVideoHole();
}

/** Puts the front player's node (or `slug`'s) into `target`. */
export function mountPlayerNode(target: HTMLElement, slug = usePlayerDock.getState().slug): void {
  if (!slug) return;
  const node = playerNodeFor(slug);
  if (node.parentElement === target) return;
  target.appendChild(node);
  // Same size in its new place, maybe: no resize to notice the move.
  syncVideoHole();
}

/** The channel page's slot mounted (call from a layout effect). A kept player of that channel comes back to the front. */
export function dockPlayer(slug: string, slot: HTMLElement): void {
  mountPlayerNode(slot, slug);
  usePlayerDock.setState((s) => ({ slug, slot, kept: s.kept.filter((k) => k !== slug) }));
}

/** The slot unmounts: the stream moves to the mini player, or stops if that's turned off; leaving for another panel keeps it. */
export function undockPlayer(slot: HTMLElement): void {
  const { slot: current, slug } = usePlayerDock.getState();
  if (current !== slot) return;
  const node = slug ? nodes.get(slug) : undefined;
  if (node?.parentElement === slot) park(node);
  if (leavingForPanel && keepFrontPlayer()) return;
  usePlayerDock.setState({ slot: null, slug: useSettings.getState().miniPlayer ? slug : null });
}

let leavingForPanel = false;

/** Set while the app switches panels (tabs.ts): the stream on the page left is kept, playing, instead of going to the mini player. */
export function setLeavingForPanel(leaving: boolean): void {
  leavingForPanel = leaving;
}

/**
 * Moves the player in front to the kept ones (the oldest beyond `MAX_KEPT` stops). Where the native player (mpv) plays
 * one at a time it can't: false, and it stays where it is.
 */
export function keepFrontPlayer(): boolean {
  const { slug, kept } = usePlayerDock.getState();
  if (!slug || (playsNatively(slug) && !nativePlayersSideBySide())) return false;
  const node = nodes.get(slug);
  if (node) park(node);
  usePlayerDock.setState({ slug: null, slot: null, kept: [slug, ...kept.filter((k) => k !== slug)].slice(0, MAX_KEPT) });
  return true;
}

/** Stops the kept players `keep` says no to. */
export function keepPlayersWhere(keep: (slug: string) => boolean): void {
  const { kept } = usePlayerDock.getState();
  if (kept.some((k) => !keep(k))) usePlayerDock.setState({ kept: kept.filter(keep) });
}

/** Stops the player in front (the kept ones stay). */
export function closeMiniPlayer(): void {
  usePlayerDock.setState({ slug: null, slot: null });
}

export function resetMiniPlayerLayout(): void {
  updateSettings({ miniPlayerLayout: DEFAULT_MINI_PLAYER_LAYOUT });
}

const MIN_WIDTH = 240;
const MAX_WIDTH = 960;

/** The mini player's width for the one the user chose, in a window this wide with `room` px of height for it. */
export function clampMiniWidth(width: number, viewportWidth: number, room: number): number {
  return Math.round(Math.min(MAX_WIDTH, viewportWidth * 0.6, (room * 16) / 9, Math.max(MIN_WIDTH, width)));
}
