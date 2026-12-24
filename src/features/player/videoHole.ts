import { useCallback, useLayoutEffect, type RefCallback, type RefObject } from "react";
import { webviewZoom } from "@/app/appearance";
import { sendToPlayer } from "./nativePlayerHandle";

/**
 * The video holes (Linux, native players): mpv draws the pictures under the transparent WebView, so the page must let them
 * through exactly where the players are. Each player has a hole of its own; a floating one (the mini player, `z` 1) lies over the
 * page's (`z` 0), and one in an overlay (a clip, `z` 2) over both, as its picture does in the backend.
 *
 * - While a hole is open, `<html data-video-hole>` makes `html`, `body` and every `[data-hole-path]` element (the boxes from
 *   `body` down to the player slot and the mini player) transparent (index.css). What those painted lives in decoration layers.
 * - Decoration layers (the app's ground, the themes' scenes) and the page content the mini player floats over register with
 *   `holeClip` / `useHoleClip`: each gets a `clip-path` with a rounded hole where each player is, but for one it contains
 *   (the channel page holds its own player, whose controls and overlays draw over the video on purpose).
 * - A page player's own box is clipped around a floating hole over it, so its controls don't cover the floating picture.
 * - Each player's rect goes to the backend (`native_player_set_rect`) from the same callback that moves the holes: a
 *   ResizeObserver on the player, its ancestors and the clipped layers, window resize, scrolling of an ancestor, fullscreen changes, and the player
 *   node's moves between the channel page and the mini player (`syncVideoHole`). No polling, no animation-frame loop; the
 *   animations and transitions that would move the player without any of these firing are off while a hole is open
 *   (`[data-hole-still]`, index.css).
 */

/** Where a player's hole lies: in the page, in the mini player over it, or in an overlay over the whole app. */
export type HoleLevel = 0 | 1 | 2;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * `native_player_set_rect`'s argument, in CSS px of the window (the WebView's viewport at zoom 1): the player's whole box (the
 * picture keeps its size and rounding), and `clip`, the part of it on screen (scroll containers and the window cut the rest).
 */
export interface NativeRect extends Rect {
  radius: number;
  visible: boolean;
  clip: Rect | null;
}

const HIDDEN: NativeRect = { x: 0, y: 0, w: 0, h: 0, radius: 0, visible: false, clip: null };

/** The overlap of two rects; zero-sized when they don't meet. */
export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x);
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y);
  return { x, y, w, h };
}

const empty = (r: Rect) => r.w <= 0 || r.h <= 0;

/** Positions this close (px) are the same: with fractional zoom, edges that meet differ by a rounding error. */
const SAME_PX = 0.01;

const thin = (r: Rect) => r.w <= SAME_PX || r.h <= SAME_PX;

/** What is left of `a` without `b`: at most four rects that don't overlap, none of them a sliver. */
export function subtractRect(a: Rect, b: Rect): Rect[] {
  const cut = intersect(a, b);
  if (thin(cut)) return [a];
  const right = cut.x + cut.w;
  const bottom = cut.y + cut.h;
  return [
    { x: a.x, y: a.y, w: a.w, h: cut.y - a.y },
    { x: a.x, y: cut.y, w: cut.x - a.x, h: cut.h },
    { x: right, y: cut.y, w: a.x + a.w - right, h: cut.h },
    { x: a.x, y: bottom, w: a.w, h: a.y + a.h - bottom },
  ].filter((part) => !thin(part));
}

/** A hole as cut: the player's box, its rounding, and the part of the page it shows in (a scroll container cuts the rest). */
export interface HoleShape {
  rect: Rect;
  radius: number;
  clip: Rect;
}

/** The open holes by player, one each. `T` is whatever stands for the place of a hole. */
export class HoleRegistry<T> {
  private readonly holes = new Map<number, { player: number; z: HoleLevel; element: T }>();

  get size(): number {
    return this.holes.size;
  }

  /** Opens the player's hole, or moves the one it has. */
  open(player: number, z: HoleLevel, element: T): void {
    this.holes.set(player, { player, z, element });
  }

  /** Closes the player's hole; with `element` only if it is still there (the player may have opened its next one already). */
  close(player: number, element?: T): boolean {
    if (element !== undefined && this.holes.get(player)?.element !== element) return false;
    return this.holes.delete(player);
  }

  /** As the backend stacks the pictures: the floating ones last, else in the order they opened. */
  bottomFirst(): Array<{ player: number; z: HoleLevel; element: T }> {
    return [...this.holes.values()].sort((a, b) => a.z - b.z);
  }
}

/** Two decimals at most; `-0` prints as `0`. */
function num(n: number): string {
  return String(Math.round(n * 100) / 100 || 0);
}

/**
 * A `clip-path` keeping the whole viewport but the holes (bottom first): `path(evenodd, "<viewport rect> <rounded rect>…")`.
 * `origin` is where the clipped element's box starts in the viewport (its path is drawn in its own coordinates). A hole is only
 * its part inside `clip`, square where it is cut. `"none"` (no clip) without any.
 *
 * Even-odd would paint an overlap again, so a lower hole is cut to the parts beside the holes above it. The upper hole is square
 * at a corner over a lower one: the backend leaves the upper picture's corners see-through, and the lower one shows there.
 */
export function holeClipPath(
  viewport: { w: number; h: number },
  holes: readonly HoleShape[],
  origin: { x: number; y: number } = { x: 0, y: 0 },
): string {
  const boxes = holes.map(({ rect, clip }) => intersect(rect, clip));
  const inner = holes.flatMap((hole, i) => {
    const below = boxes.slice(0, i).map((box, k) => inset(box, holes[k]!.radius));
    return boxes
      .slice(i + 1)
      .reduce((parts, above) => parts.flatMap((part) => subtractRect(part, above)), [boxes[i]!])
      .filter((part) => !empty(part))
      .map((part) => partPath(hole, part, below, origin))
      .filter((path) => path !== "");
  });
  if (inner.length === 0) return "none";
  const ox = -origin.x;
  const oy = -origin.y;
  const outer = `M${num(ox)} ${num(oy)}H${num(viewport.w + ox)}V${num(viewport.h + oy)}H${num(ox)}Z`;
  return `path(evenodd, "${[outer, ...inner].join(" ")}")`;
}

/** `box` without a border of `by`: clear of its rounded corners. */
function inset(box: Rect, by: number): Rect {
  return { x: box.x + by, y: box.y + by, w: box.w - 2 * by, h: box.h - 2 * by };
}

/**
 * The outline of one part of a hole: the whole rounded hole cut to `box`, as the backend cuts the picture. `""` when nothing is
 * left of it. `below`: where other holes' video lies behind it.
 */
function partPath({ rect, radius }: HoleShape, box: Rect, below: Rect[], origin: { x: number; y: number }): string {
  const r = Math.max(0, Math.min(radius, rect.w / 2, rect.h / 2));
  // Clockwise from the top left: each corner of the part, the way into the part from there, and the way to it from the middle of
  // the hole's own rounding at that corner.
  const corners = [
    { sx: 1, sy: 1 },
    { sx: -1, sy: 1 },
    { sx: -1, sy: -1 },
    { sx: 1, sy: -1 },
  ].map(({ sx, sy }) => {
    const x = sx > 0 ? box.x : box.x + box.w;
    const y = sy > 0 ? box.y : box.y + box.h;
    const dx = Math.min(r, ((sx > 0 ? rect.x : rect.x + rect.w) - x) * sx + r);
    const dy = Math.min(r, ((sy > 0 ? rect.y : rect.y + rect.h) - y) * sy + r);
    const square = { x: sx > 0 ? x : x - r, y: sy > 0 ? y : y - r };
    const covered = below.some(
      (b) =>
        square.x >= b.x - SAME_PX &&
        square.y >= b.y - SAME_PX &&
        square.x + r <= b.x + b.w + SAME_PX &&
        square.y + r <= b.y + b.h + SAME_PX,
    );
    // No rounding where the corner lies within it already (it is cut far enough in), or where other video is behind it.
    return { x, y, sx, sy, dx, dy, round: !covered && beyond(dx, dy, r) };
  });
  const point = (x: number, y: number) => `${num(x - origin.x)} ${num(y - origin.y)}`;
  /** Up to a corner, and round it if it is rounded; `at` is where the outline goes on from. */
  const steps = corners.flatMap((corner, i) => {
    const { x, y, sx, sy, dx, dy, round } = corner;
    // The arc of a corner beside it takes this one away.
    if (corners.some((c) => c !== corner && c.round && beyond(c.dx - Math.abs(x - c.x), c.dy - Math.abs(y - c.y), r))) return [];
    // Along the sides into the top left and bottom right corners, along the top and the bottom into the others.
    const upright = i % 2 === 0;
    if (!round) return [{ to: upright ? `V${num(y - origin.y)}` : `H${num(x - origin.x)}`, arc: "", at: point(x, y) }];
    // Where the arc meets the edges at this corner, or the opposite ones when the part is thinner than the arc.
    const alongX = dx - chord(dy, r);
    const alongY = dy - chord(dx, r);
    const wide = alongX <= box.w;
    const high = alongY <= box.h;
    if ((!wide || !high) && beyond(dx - box.w, dy - box.h, r)) return [];
    const onX = wide ? { x: x + sx * alongX, y } : { x: x + sx * box.w, y: y + sy * (dy - chord(dx - box.w, r)) };
    const onY = high ? { x, y: y + sy * alongY } : { x: x + sx * (dx - chord(dy - box.h, r)), y: y + sy * box.h };
    const [from, end] = upright ? [onY, onX] : [onX, onY];
    const vertical = upright === (upright ? high : wide);
    return [
      {
        to: vertical ? `V${num(from.y - origin.y)}` : `H${num(from.x - origin.x)}`,
        arc: `A${num(r)} ${num(r)} 0 0 1 ${point(end.x, end.y)}`,
        at: point(end.x, end.y),
      },
    ];
  });
  const [first, ...rest] = steps;
  if (!first || rest.length === 0) return "";
  // Square there, the closing "Z" draws that edge.
  return [`M${first.at}`, ...rest.flatMap(({ to, arc }) => [to, arc]), ...(first.arc ? [first.to, first.arc] : []), "Z"].join("");
}

/** Whether a point `dx`, `dy` from the middle of a rounding towards its corner lies outside the arc. */
const beyond = (dx: number, dy: number, r: number) => dx > 0 && dy > 0 && Math.hypot(dx, dy) > r + SAME_PX;

/** How far the arc is from its middle on one axis, `d` from it on the other. */
const chord = (d: number, r: number) => Math.sqrt(Math.max(0, r * r - d * d));

/**
 * The rect for the backend: the player's box and `shownBox`, its part on screen (both CSS px of the viewport), in window px at
 * the webview's zoom, which the backend then scales to device px. Hidden while nothing of it is on screen (scrolled away,
 * parked between the channel page and the mini player).
 */
export function nativeRect(rect: Rect, radius: number, shownBox: Rect, zoom: number): NativeRect {
  const clip = intersect(rect, shownBox);
  if (empty(rect) || empty(clip)) return HIDDEN;
  const scale = (r: Rect): Rect => ({ x: r.x * zoom, y: r.y * zoom, w: r.w * zoom, h: r.h * zoom });
  return { ...scale(rect), radius: radius * zoom, visible: true, clip: scale(clip) };
}

/** A computed corner radius in px (percentages of the box's shorter side). */
function cornerPx(value: string, box: DOMRect): number {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return value.trim().endsWith("%") ? (n / 100) * Math.min(box.width, box.height) : n;
}

/** Same box, to half a px. */
function sameBox(a: DOMRect, b: DOMRect): boolean {
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

/**
 * The player's rounding as drawn: the largest corner radius of the element and of the ancestors with the same box (the
 * channel page's card and the mini player round and clip the player; it has no rounding of its own).
 */
function drawnRadius(element: HTMLElement, box: DOMRect): number {
  let radius = 0;
  for (let node: HTMLElement | null = element; node && node !== document.body; node = node.parentElement) {
    if (node !== element && !sameBox(node.getBoundingClientRect(), box)) break;
    radius = Math.max(radius, cornerPx(getComputedStyle(node).borderTopLeftRadius, box));
  }
  return radius;
}

/**
 * The part of the player on screen: the viewport cut by every ancestor that clips its overflow (the channel page's scrolling
 * column). Up to a fixed or fullscreen box, whose own ancestors don't clip it.
 */
function onScreenBox(element: HTMLElement, viewport: Rect): Rect {
  let box = viewport;
  for (let node: HTMLElement | null = element; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (node !== element && (style.overflowX !== "visible" || style.overflowY !== "visible")) {
      const b = node.getBoundingClientRect();
      // Overflow is cut at the padding box.
      box = intersect(box, { x: b.left + node.clientLeft, y: b.top + node.clientTop, w: node.clientWidth, h: node.clientHeight });
    }
    if (node === document.fullscreenElement || style.position === "fixed") break;
  }
  return box;
}

interface Hole {
  element: HTMLElement;
  /** The least corner radius. */
  radius: number;
  /** Where it is now, `clip` being the part of the box on screen; null while empty or off screen. */
  shown: HoleShape | null;
}

const holes = new HoleRegistry<Hole>();
type OpenHole = ReturnType<typeof holes.bottomFirst>[number];

/** The clipped layers, each with the lowest level of holes that cut it. */
const clipped = new Map<HTMLElement, HoleLevel>();
const appliedClip = new WeakMap<HTMLElement, string>();
/** Page players' boxes clipped around a floating hole now, and the clip-path each had before. */
const clippedBoxes = new Map<HTMLElement, { before: string; clip: string }>();
/** Watches the players and their ancestors (any of them changing size can move one). */
let chainObserver: ResizeObserver | null = null;
let observed = new Set<Element>();
/** Watches the clipped layers: one that changes size may have moved too (the page beside the rail opening). */
let clipObserver: ResizeObserver | null = null;
/** What the backend last heard of each player. */
const lastSent = new Map<number, { rect: string; z: HoleLevel }>();

function setClip(element: HTMLElement, clip: string): void {
  if (appliedClip.get(element) === clip) return;
  appliedClip.set(element, clip);
  element.style.clipPath = clip;
}

const viewportRect = (): Rect => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight });

/** The clip-path of something at `box`: cut by the holes (bottom first) that overlap it, `""` for none. */
function clipAround(box: Rect, open: readonly OpenHole[], viewport: Rect): string {
  const shapes: HoleShape[] = [];
  for (const { element: hole } of open) {
    if (hole.shown && !empty(intersect(hole.shown.clip, box))) shapes.push(hole.shown);
  }
  const clip = holeClipPath(viewport, shapes, box);
  return clip === "none" ? "" : clip;
}

/**
 * The clip of a layer: the holes that overlap it, from level `from` up, but for one it contains. Only those: a clip-path makes its element a stacking
 * context, which would confine the popups of the rail or of a page elsewhere on screen.
 */
function layerClip(layer: HTMLElement, from: HoleLevel, open: readonly OpenHole[], viewport: Rect): string {
  const outside = open.filter(({ z, element: hole }) => z >= from && hole.shown && !layer.contains(hole.element));
  if (outside.length === 0) return "";
  const b = layer.getBoundingClientRect();
  return clipAround({ x: b.left, y: b.top, w: b.width, h: b.height }, outside, viewport);
}

/** Clips the players' own boxes around the holes above them; one no longer under any gets the clip-path it had back. */
function clipBoxes(open: readonly OpenHole[], viewport: Rect): void {
  const clips = new Map<HTMLElement, string>();
  for (const { z, element: hole } of open) {
    const above = open.filter((other) => other.z > z);
    const clip = hole.shown && above.length > 0 ? clipAround(hole.shown.rect, above, viewport) : "";
    if (clip) clips.set(hole.element, clip);
  }
  for (const [element, { before }] of clippedBoxes) {
    if (clips.has(element)) continue;
    element.style.clipPath = before;
    clippedBoxes.delete(element);
  }
  for (const [element, clip] of clips) {
    const applied = clippedBoxes.get(element);
    if (applied?.clip === clip) continue;
    clippedBoxes.set(element, { before: applied?.before ?? element.style.clipPath, clip });
    element.style.clipPath = clip;
  }
}

function send(player: number, z: HoleLevel, rect: NativeRect): void {
  const key = JSON.stringify(rect);
  const last = lastSent.get(player);
  // `z` only orders the pictures: on its own it is worth a message only beside another one.
  if (last?.rect === key && (last.z === z || !rect.visible || holes.size < 2)) return;
  lastSent.set(player, { rect: key, z });
  void sendToPlayer(player, "set_rect", { rect: { ...rect, z } }).catch(() => undefined);
}

const onLayoutChange = () => syncVideoHole();

/** Observes the players and each of their ancestors; re-done when one changes parents, opens or closes. */
function observeChains(open: readonly OpenHole[]): void {
  const chain = new Set<Element>();
  for (const { element: hole } of open) {
    for (let node: Element | null = hole.element; node && !chain.has(node); node = node.parentElement) chain.add(node);
  }
  if (chain.size === observed.size && [...chain].every((node) => observed.has(node))) return;
  chainObserver?.disconnect();
  observed = chain;
  chainObserver ??= new ResizeObserver(onLayoutChange);
  for (const node of chain) chainObserver.observe(node);
}

/** Measures the players and moves the holes and the native pictures there. Call after moving one without a resize. */
export function syncVideoHole(): void {
  if (holes.size === 0) return;
  const open = holes.bottomFirst();
  observeChains(open);
  const viewport = viewportRect();
  const zoom = webviewZoom();
  // A player in fullscreen covers the others, whose pictures would lie over it (their boxes are hidden, index.css).
  const fullscreen = document.fullscreenElement;
  const covering = fullscreen !== null && open.some(({ element: hole }) => fullscreen.contains(hole.element));
  for (const { player, z, element: hole } of open) {
    const { element } = hole;
    let native = HIDDEN;
    hole.shown = null;
    if (element.isConnected && !(covering && !fullscreen.contains(element))) {
      const box = element.getBoundingClientRect();
      const rect = { x: box.left, y: box.top, w: box.width, h: box.height };
      const radius = Math.max(hole.radius, drawnRadius(element, box));
      const clip = intersect(rect, onScreenBox(element, viewport));
      native = nativeRect(rect, radius, clip, zoom);
      if (native.visible) hole.shown = { rect, radius, clip };
    }
    send(player, z, native);
  }
  // Batch all layout reads before clip-path style writes to avoid forced synchronous reflow per layer.
  const updates: Array<[HTMLElement, string]> = [];
  for (const [layer, from] of clipped) updates.push([layer, layerClip(layer, from, open, viewport)]);
  for (const [layer, clip] of updates) setClip(layer, clip);
  clipBoxes(open, viewport);
}

/** Where the open holes are on screen, bottom first. */
export function shownHoles(): HoleShape[] {
  return holes.bottomFirst().flatMap(({ element: hole }) => hole.shown ?? []);
}

/**
 * Clips `element` around the holes while any is open, until the returned function is called. `from`: the lowest level of holes
 * that cut it; what lies over the players below stays whole there.
 */
export function clipUnderHole(element: HTMLElement, from: HoleLevel = 0): () => void {
  clipped.set(element, from);
  setClip(element, layerClip(element, from, holes.bottomFirst(), viewportRect()));
  clipObserver?.observe(element);
  return () => {
    clipObserver?.unobserve(element);
    clipped.delete(element);
    setClip(element, "");
    appliedClip.delete(element);
  };
}

/** Ref for a decoration layer (or page content under the mini player) that must leave the videos visible. */
export const holeClip: RefCallback<HTMLElement> = (element) => (element ? clipUnderHole(element) : undefined);

/** `holeClip` for the ground of an overlay: it dims the players under it, and only an overlay's own shows through it. */
export const overlayHoleClip: RefCallback<HTMLElement> = (element) => (element ? clipUnderHole(element, 2) : undefined);

/** `holeClip` for an element that has a ref of its own. */
export function useHoleClip<T extends HTMLElement>(ref: RefObject<T | null>): RefCallback<T> {
  return useCallback(
    (element: T | null) => {
      if (!element) return;
      ref.current = element;
      const release = clipUnderHole(element);
      return () => {
        release();
        ref.current = null;
      };
    },
    [ref],
  );
}

function onScroll(event: Event): void {
  // Only scrolling that can move a player (the channel page's column); the chat scrolls all the time.
  const target = event.target;
  const moves = ({ element: hole }: OpenHole) => target === document || (target instanceof Node && target.contains(hole.element));
  if (holes.bottomFirst().some(moves)) syncVideoHole();
}

/**
 * Opens the hole for a player at `element` (see the module comment); the returned function closes it and hides its picture. A
 * player has one hole: opening the next one before the old one is closed moves it, and closing the old one then does nothing.
 */
export function openVideoHole(element: HTMLElement, { player, radius, z }: { player: number; radius: number; z: HoleLevel }): () => void {
  const opened: Hole = { element, radius, shown: null };
  holes.open(player, z, opened);
  document.documentElement.dataset.videoHole = "";
  window.addEventListener("resize", onLayoutChange);
  document.addEventListener("fullscreenchange", onLayoutChange);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  if (!clipObserver) {
    clipObserver = new ResizeObserver(onLayoutChange);
    for (const layer of clipped.keys()) clipObserver.observe(layer);
  }
  syncVideoHole();
  return () => {
    if (!holes.close(player, opened)) return;
    if (holes.size > 0) {
      syncVideoHole();
    } else {
      chainObserver?.disconnect();
      observed = new Set();
      clipObserver?.disconnect();
      clipObserver = null;
      window.removeEventListener("resize", onLayoutChange);
      document.removeEventListener("fullscreenchange", onLayoutChange);
      document.removeEventListener("scroll", onScroll, { capture: true });
      for (const layer of clipped.keys()) setClip(layer, "");
      clipBoxes([], viewportRect());
      delete document.documentElement.dataset.videoHole;
    }
    send(player, z, HIDDEN);
    lastSent.delete(player);
  };
}

/** The player of an open hole became the floating one, or the page's again: closing and opening it would blink. */
export function restackVideoHole(player: number, z: HoleLevel): void {
  const open = holes.bottomFirst().find((hole) => hole.player === player);
  if (!open || open.z === z) return;
  holes.open(player, z, open.element);
  // Alone there is nothing to be above or below.
  if (holes.size > 1) syncVideoHole();
}

/**
 * While a native player plays in `element` (null options: none does), keeps the page transparent over `element` and the
 * native picture on it, through every layout change. `radius` is the least corner radius; the drawn one (an ancestor's rounding
 * that clips the player) is read from the computed style at each update, as the theatre, the mini player and the themes change it.
 * `z`: the hole's level.
 */
export function useVideoHole(element: HTMLElement | null, options: { player: number; radius: number; z: HoleLevel } | null): void {
  const { player = null, radius = 0, z = 0 } = options ?? {};
  useLayoutEffect(() => {
    if (player === null || !element) return;
    return openVideoHole(element, { player, radius, z });
    // Not `z`: the open hole changes it below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element, radius, player]);
  useLayoutEffect(() => {
    if (player !== null) restackVideoHole(player, z);
  }, [player, z]);
}
