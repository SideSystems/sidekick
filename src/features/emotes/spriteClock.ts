import { platform, type Platform } from "@/lib/platform";
import type { SpriteInfo } from "./emoteSprite";

type Animated = Extract<SpriteInfo, { kind: "animated" }>;

interface Entry {
  element: HTMLElement;
  columns: number;
  rows: number;
  /** When each frame ends, from the loop's start, in ms. */
  ends: number[];
  duration: number;
  shown: number;
  /** On screen or near it (`IntersectionObserver`); offscreen emotes keep their frame and cost nothing. */
  visible: boolean;
}

const entries = new Set<Entry>();
let frame = 0;

/** Which frame shows `at` ms into a loop whose frames end at `ends`. */
export function frameAt(ends: readonly number[], at: number): number {
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((ends[mid] ?? 0) > at) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** The transform that shows frame `index` of a sprite element sized `columns` × `rows` frames. */
export function frameTransform(index: number, columns: number, rows: number): string {
  const x = ((index % columns) / columns) * 100;
  const y = (Math.floor(index / columns) / rows) * 100;
  return `translate(-${x}%, -${y}%)`;
}

/** When (same clock as `now`) the frame showing at `now` ends, for a loop that started at time 0; `Infinity` if it never changes. */
export function nextChangeAt(ends: readonly number[], duration: number, now: number): number {
  if (duration <= 0 || ends.length <= 1) return Infinity;
  const at = now % duration;
  return now - at + (ends[frameAt(ends, at)] ?? duration);
}

/**
 * The grid emote frame changes are batched to, in ms; 0 for none. On Linux every page repaint makes GTK3 re-composite the
 * whole window on the CPU, and emotes changing frames each at their own moment kept the page repainting at up to the
 * display's rate; on a 40 ms grid they repaint together at most 25 times a second.
 */
export function frameGridMs(p: Platform): number {
  return p === "linux" ? 40 : 0;
}

const GRID_MS = frameGridMs(platform);

const byElement = new Map<Element, Entry>();
/** `undefined` until first needed; `null` where the engine has none (every emote then counts as visible). */
let observer: IntersectionObserver | null | undefined;
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

const hidden = () => typeof document !== "undefined" && document.hidden;

function cancel() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (frame !== 0) cancelAnimationFrame(frame);
  frame = 0;
}

/** Draws on the next animation frame (now, not at the next frame change): an emote came into view, or the page did. */
function wake() {
  cancel();
  if (hidden() || typeof requestAnimationFrame !== "function") return;
  for (const entry of entries) {
    if (entry.visible) {
      frame = requestAnimationFrame(tick);
      return;
    }
  }
}

function tick(now: number) {
  frame = 0;
  let due = Infinity;
  for (const entry of entries) {
    if (!entry.visible) continue;
    const index = entry.duration > 0 ? frameAt(entry.ends, now % entry.duration) : 0;
    if (index !== entry.shown) {
      entry.shown = index;
      entry.element.style.transform = frameTransform(index, entry.columns, entry.rows);
    }
    due = Math.min(due, nextChangeAt(entry.ends, entry.duration, now));
  }
  if (due === Infinity || hidden()) return;
  if (GRID_MS > 0) due = Math.ceil(due / GRID_MS) * GRID_MS;
  // Sleep until the soonest visible frame change instead of waking at the display's rate (up to 240 Hz) for nothing.
  timer = setTimeout(
    () => {
      timer = null;
      frame = requestAnimationFrame(tick);
    },
    Math.max(0, due - performance.now()),
  );
}

function visibilityObserver(): IntersectionObserver | null {
  if (observer === undefined) {
    observer =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (changes) => {
              let woke = false;
              for (const change of changes) {
                const entry = byElement.get(change.target);
                if (!entry) continue;
                if (change.isIntersecting && !entry.visible) woke = true;
                entry.visible = change.isIntersecting;
              }
              if (woke) wake();
            },
            { rootMargin: "64px" },
          )
        : null;
  }
  return observer;
}

function listen() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => (document.hidden ? cancel() : wake()));
}

/**
 * Steps a sprite element through its frames until the returned function is called. One clock for every emote on the
 * page, a style change only when an emote's frame changes, and no wake-up between frame changes, for emotes out of view
 * or while the page is hidden: WebKitGTK runs Web Animations on the main thread at the display's rate, which cost a busy
 * chat about half a core, and on Linux every repaint re-composites the whole window. All copies of an emote show the same
 * frame, as animated images do.
 */
export function animateSprite(element: HTMLElement, info: Animated): () => void {
  let elapsed = 0;
  const ends = info.durations.map((ms) => (elapsed += ms));
  const entry: Entry = {
    element,
    columns: info.columns,
    rows: Math.ceil(info.durations.length / info.columns),
    ends,
    duration: elapsed,
    shown: -1,
    visible: true,
  };
  entries.add(entry);
  byElement.set(element, entry);
  visibilityObserver()?.observe(element);
  listen();
  if (timer !== null || frame !== 0) {
    // Clock is already scheduled on the frame grid: position the new sprite immediately without breaking grid alignment.
    const index = entry.duration > 0 ? frameAt(entry.ends, performance.now() % entry.duration) : 0;
    entry.shown = index;
    entry.element.style.transform = frameTransform(index, entry.columns, entry.rows);
  } else {
    wake();
  }
  return () => {
    entries.delete(entry);
    if (byElement.get(element) === entry) byElement.delete(element);
    observer?.unobserve(element);
    element.style.transform = "";
    if (entries.size === 0) cancel();
  };
}
