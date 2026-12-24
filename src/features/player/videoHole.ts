import { useCallback, useLayoutEffect, type RefCallback, type RefObject } from "react";
import { webviewZoom } from "@/app/appearance";
import { sendToPlayer } from "./nativePlayerHandle";

/**
 * The video hole (Linux, native player): mpv draws the picture under the transparent WebView, so the page must let it through
 * exactly where the player is.
 *
 * - While a hole is open, `<html data-video-hole>` makes `html`, `body` and every `[data-hole-path]` element (the boxes from
 *   `body` down to the player slot and the mini player) transparent (index.css). What those painted lives in decoration layers.
 * - Decoration layers (the app's ground, the themes' scenes) and the page content the mini player floats over register with
 *   `holeClip` / `useHoleClip`: each gets a `clip-path` with a rounded hole where the player is, unless it contains the player
 *   (the channel page holds its own player, whose controls and overlays draw over the video on purpose).
 * - The player's rect goes to the backend (`native_player_set_rect`) from the same callback that moves the holes: a
 *   ResizeObserver on the player, its ancestors and the clipped layers, window resize, scrolling of an ancestor, fullscreen changes, and the player
 *   node's moves between the channel page and the mini player (`syncVideoHole`). No polling, no animation-frame loop; the
 *   animations and transitions that would move the player without any of these firing are off while a hole is open
 *   (`[data-hole-still]`, index.css).
 */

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

/** Two decimals at most; `-0` prints as `0`. */
function num(n: number): string {
  return String(Math.round(n * 100) / 100 || 0);
}

/**
 * A `clip-path` keeping the whole viewport but a rounded rect: `path(evenodd, "<viewport rect> <rounded rect>")`. `origin` is
 * where the clipped element's box starts in the viewport (its path is drawn in its own coordinates). `clip`: the part of
 * `rect` on screen (a scroll container cuts the rest); the hole is only that part, square where it is cut. `"none"` (no clip)
 * for an empty hole.
 */
export function holeClipPath(
  viewport: { w: number; h: number },
  rect: Rect,
  radius: number,
  origin: { x: number; y: number } = { x: 0, y: 0 },
  clip: Rect = rect,
): string {
  const box = intersect(rect, clip);
  if (empty(rect) || empty(box)) return "none";
  const ox = -origin.x;
  const oy = -origin.y;
  const outer = `M${num(ox)} ${num(oy)}H${num(viewport.w + ox)}V${num(viewport.h + oy)}H${num(ox)}Z`;
  const left = box.x + ox;
  const top = box.y + oy;
  const right = left + box.w;
  const bottom = top + box.h;
  // A corner keeps its rounding only where neither of its edges is cut.
  const r = Math.max(0, Math.min(radius, box.w / 2, box.h / 2));
  const cutLeft = box.x > rect.x;
  const cutTop = box.y > rect.y;
  const cutRight = box.x + box.w < rect.x + rect.w;
  const cutBottom = box.y + box.h < rect.y + rect.h;
  const tl = cutTop || cutLeft ? 0 : r;
  const tr = cutTop || cutRight ? 0 : r;
  const br = cutBottom || cutRight ? 0 : r;
  const bl = cutBottom || cutLeft ? 0 : r;
  const arc = (c: number, x: number, y: number) => (c === 0 ? "" : `A${num(c)} ${num(c)} 0 0 1 ${num(x)} ${num(y)}`);
  const inner = [
    `M${num(left + tl)} ${num(top)}`,
    `H${num(right - tr)}`,
    arc(tr, right, top + tr),
    `V${num(bottom - br)}`,
    arc(br, right - br, bottom),
    `H${num(left + bl)}`,
    arc(bl, left, bottom - bl),
    // Square there, the closing "Z" draws that edge.
    tl === 0 ? "" : `V${num(top + tl)}`,
    arc(tl, left + tl, top),
    "Z",
  ].join("");
  return `path(evenodd, "${outer} ${inner}")`;
}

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
function onScreenBox(element: HTMLElement): Rect {
  let box: Rect = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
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
  /** The native player drawn there. */
  player: number;
  element: HTMLElement;
  radius: number;
}

/** The open hole (one at a time: the backend draws one native player). */
let hole: Hole | null = null;
/** Where the hole is now (the player's box and the part of it on screen); null while closed, empty or off screen. */
let shown: { rect: Rect; radius: number; box: Rect } | null = null;
const clipped = new Set<HTMLElement>();
const appliedClip = new WeakMap<HTMLElement, string>();
/** Watches the player and its ancestors (any of them changing size can move it). */
let chainObserver: ResizeObserver | null = null;
let observed: Element[] = [];
/** Watches the clipped layers: one that changes size may have moved too (the page beside the rail opening). */
let clipObserver: ResizeObserver | null = null;
let lastSent = "";

function setClip(element: HTMLElement, clip: string): void {
  if (appliedClip.get(element) === clip) return;
  appliedClip.set(element, clip);
  element.style.clipPath = clip;
}

/**
 * Cuts the hole into a layer that overlaps it. Only those: a clip-path makes its element a stacking context, which would confine
 * the popups of the rail or of a page elsewhere on screen.
 */
function applyClip(element: HTMLElement): void {
  if (!hole || !shown || element.contains(hole.element)) return setClip(element, "");
  const b = element.getBoundingClientRect();
  if (empty(intersect(shown.box, { x: b.left, y: b.top, w: b.width, h: b.height }))) return setClip(element, "");
  const viewport = { w: window.innerWidth, h: window.innerHeight };
  const clip = holeClipPath(viewport, shown.rect, shown.radius, { x: b.left, y: b.top }, shown.box);
  setClip(element, clip === "none" ? "" : clip);
}

function send(player: number, rect: NativeRect): void {
  const key = JSON.stringify([player, rect]);
  if (key === lastSent) return;
  lastSent = key;
  void sendToPlayer(player, "set_rect", { rect }).catch(() => undefined);
}

const onLayoutChange = () => syncVideoHole();

/** Observes the player and each of its ancestors; re-done when it changes parents. */
function observeChain(element: HTMLElement): void {
  const chain: Element[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) chain.push(node);
  if (chain.length === observed.length && chain.every((node, i) => node === observed[i])) return;
  chainObserver?.disconnect();
  observed = chain;
  chainObserver ??= new ResizeObserver(onLayoutChange);
  for (const node of chain) chainObserver.observe(node);
}

/** Measures the player and moves the holes and the native picture there. Call after moving it without a resize. */
export function syncVideoHole(): void {
  if (!hole) return;
  const { element, player } = hole;
  if (!element.isConnected) {
    shown = null;
  } else {
    observeChain(element);
    const box = element.getBoundingClientRect();
    const rect = { x: box.left, y: box.top, w: box.width, h: box.height };
    const radius = Math.max(hole.radius, drawnRadius(element, box));
    const onScreen = intersect(rect, onScreenBox(element));
    const native = nativeRect(rect, radius, onScreen, webviewZoom());
    shown = native.visible ? { rect, radius, box: onScreen } : null;
    send(player, native);
  }
  // Batch all layout reads before clip-path style writes to avoid forced synchronous reflow per layer.
  const updates: Array<[HTMLElement, string]> = [];
  const viewport = shown ? { w: window.innerWidth, h: window.innerHeight } : null;
  for (const layer of clipped) {
    if (!hole || !shown || !viewport || layer.contains(hole.element)) {
      updates.push([layer, ""]);
      continue;
    }
    const b = layer.getBoundingClientRect();
    if (empty(intersect(shown.box, { x: b.left, y: b.top, w: b.width, h: b.height }))) {
      updates.push([layer, ""]);
      continue;
    }
    const clip = holeClipPath(viewport, shown.rect, shown.radius, { x: b.left, y: b.top }, shown.box);
    updates.push([layer, clip === "none" ? "" : clip]);
  }
  for (const [layer, clip] of updates) setClip(layer, clip);
  if (!shown) send(player, HIDDEN);
}

/** Clips `element` around the hole while one is open, until the returned function is called. */
export function clipUnderHole(element: HTMLElement): () => void {
  clipped.add(element);
  applyClip(element);
  clipObserver?.observe(element);
  return () => {
    clipObserver?.unobserve(element);
    clipped.delete(element);
    setClip(element, "");
    appliedClip.delete(element);
  };
}

/** Ref for a decoration layer (or page content under the mini player) that must leave the video visible. */
export const holeClip: RefCallback<HTMLElement> = (element) => (element ? clipUnderHole(element) : undefined);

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
  // Only scrolling that can move the player (the channel page's column); the chat scrolls all the time.
  const target = event.target;
  if (hole && (target === document || (target instanceof Node && target.contains(hole.element)))) syncVideoHole();
}

/** Opens the hole for `player` at `element` (see the module comment); the returned function closes it and hides its picture. */
export function openVideoHole(element: HTMLElement, radius: number, player: number): () => void {
  const opened: Hole = { element, radius, player };
  hole = opened;
  document.documentElement.dataset.videoHole = "";
  window.addEventListener("resize", onLayoutChange);
  document.addEventListener("fullscreenchange", onLayoutChange);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  clipObserver?.disconnect();
  clipObserver = new ResizeObserver(onLayoutChange);
  for (const layer of clipped) clipObserver.observe(layer);
  syncVideoHole();
  return () => {
    if (hole !== opened) return;
    hole = null;
    shown = null;
    chainObserver?.disconnect();
    observed = [];
    clipObserver?.disconnect();
    clipObserver = null;
    window.removeEventListener("resize", onLayoutChange);
    document.removeEventListener("fullscreenchange", onLayoutChange);
    document.removeEventListener("scroll", onScroll, { capture: true });
    for (const layer of clipped) setClip(layer, "");
    delete document.documentElement.dataset.videoHole;
    send(player, HIDDEN);
    lastSent = "";
  };
}

/**
 * While the native player `player` plays in `element` (null: none does), keeps the page transparent over `element` and the
 * native picture on it, through every layout change. `radius` is the least corner radius; the drawn one (an ancestor's rounding
 * that clips the player) is read from the computed style at each update, as the theatre, the mini player and the themes change it.
 */
export function useVideoHole(element: HTMLElement | null, radius: number, player: number | null): void {
  useLayoutEffect(() => {
    if (player === null || !element) return;
    return openVideoHole(element, radius, player);
  }, [element, radius, player]);
}
