import { flushSync } from "react-dom";
import type { AroundNavHandler } from "wouter";
import { shouldUseViewTransition, tileTransitionName } from "@/features/multistream/viewTransition";
import { updateSettings, useSettings } from "@/features/settings/settings";

/** On a stream's picture (cards, the spotlight): the key of its channel. */
export const SHOT_ATTR = "data-stream-shot";

/** On the mini player: the key of the channel it plays. */
export const MINI_ATTR = "data-mini-shot";

/** How long the new page may take to load its code before the move goes on without it. */
const PAGE_WAIT_MS = 400;

/** The channel key a path shows, or null: "/t/x" is "twitch:x". */
export function keyOfPath(path: string): string | null {
  const match = /^\/([ct])\/([^/?]+)$/.exec(path);
  if (!match) return null;
  const slug = decodeURIComponent(match[2]!).toLowerCase();
  return match[1] === "t" ? `twitch:${slug}` : slug;
}

/** The link just clicked with the pointer; empty again once the click is over. Keys open pages at once, with no motion. */
let pressed: Element | null = null;
let running: ViewTransition | null = null;

/** Watches clicks for `sideNav`. Mount once. */
export function watchSideClicks(): () => void {
  let again: { x: number; y: number } | null = null;
  const onClick = (event: MouseEvent) => {
    if (event.detail === 0) return;
    // During a move the page is a picture and the click lands on the root: end the move and click what is really there.
    if (running && event.isTrusted && event.target === document.documentElement) {
      const waiting = again !== null;
      again = { x: event.clientX, y: event.clientY };
      if (waiting) return;
      const move = running;
      move.skipTransition();
      void move.finished
        .catch(() => undefined)
        .then(() => {
          const at = again!;
          again = null;
          document.elementFromPoint(at.x, at.y)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
        });
      return;
    }
    pressed = event.target instanceof Element ? event.target : null;
    setTimeout(() => (pressed = null));
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}

/** The groups whose pictures keep their size while they move: stretched, their words and icons would swell. */
const unstretched = (name: string) => name === "side-panel" || name === "top-search" || name.startsWith("nav-item-");

/**
 * The browser moves each picture by its width and height, which waits for the page, and the page is busy then: it is putting the
 * stream together. Moved by a transform instead, the pictures go on the graphics card and do not stutter with it.
 */
function moveOnGpu(): void {
  for (const { effect } of document.getAnimations()) {
    if (!(effect instanceof KeyframeEffect)) continue;
    const name = /^::view-transition-group\((.+)\)$/.exec(effect.pseudoElement ?? "")?.[1];
    const [from, to] = effect.getKeyframes();
    if (!name || !from?.width || !to?.width) continue;
    const part = (side: "width" | "height") => parseFloat(String(from[side])) / parseFloat(String(to[side]));
    const scale = unstretched(name) ? "" : ` scale(${part("width")}, ${part("height")})`;
    effect.setKeyframes([{ transform: `${String(from.transform)}${scale}`, easing: from.easing }, { transform: String(to.transform) }]);
  }
}

/** The picture of a channel that is on screen: the mini player, as that is the video itself, else the clicked card's, else any. */
function shotOf(key: string, near: Element | null): HTMLElement | null {
  const same = (el: Element) => el.getAttribute(SHOT_ATTR)?.toLowerCase() === key;
  const mini = document.querySelector<HTMLElement>(`[${MINI_ATTR}]`);
  if (mini?.getAttribute(MINI_ATTR)?.toLowerCase() === key) return mini;
  const clicked = near?.closest("a, [role=link]")?.querySelector<HTMLElement>(`[${SHOT_ATTR}]`);
  if (clicked && same(clicked)) return clicked;
  return (
    [...document.querySelectorAll<HTMLElement>(`[${SHOT_ATTR}]`)].find((el) => {
      const box = el.getBoundingClientRect();
      return same(el) && box.width > 0 && box.top >= 0 && box.bottom <= window.innerHeight;
    }) ?? null
  );
}

/**
 * Opens a page in the SIDEKICK theme as one move: the clicked stream's picture grows into the player (and shrinks back into its card on
 * the way home). For wouter's `aroundNav`. The other themes, the keyboard, reduced motion and Linux (see viewTransition.ts) go at once.
 */
export const sideNav: AroundNavHandler = (navigate, to, options) => {
  const press = pressed;
  const from = window.location.hash.replace(/^#/, "") || "/";
  const still =
    !press ||
    from === to ||
    useSettings.getState().theme !== "sidekick" ||
    !shouldUseViewTransition() ||
    typeof document.startViewTransition !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still) return navigate(to, options);

  const opening = keyOfPath(to);
  const leaving = keyOfPath(from);
  const named = new Set<HTMLElement>();
  // One element at a time may carry a name: the same stream can be on Home in more places.
  const name = (el: HTMLElement | null, key: string) => {
    if (!el) return;
    el.style.viewTransitionName = tileTransitionName(key) ?? "";
    named.add(el);
  };
  const unname = () => {
    for (const el of named) el.style.viewTransitionName = "";
    named.clear();
  };

  if (opening) name(shotOf(opening, press), opening);
  // During the move the pointer is over the root, not over what was clicked: keep its cursor, or the system's arrow flashes by.
  document.documentElement.style.cursor = getComputedStyle(press).cursor;
  const move = document.startViewTransition(async () => {
    unname();
    flushSync(() => navigate(to, options));
    // The page's code may still be on its way: wait, or the move would end on an empty window.
    const until = performance.now() + PAGE_WAIT_MS;
    while (!document.querySelector("[data-side-page]")?.firstElementChild && performance.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 10));
    if (leaving && !opening) name(shotOf(leaving, null), leaving);
  });
  running = move;
  void move.finished
    .catch(() => undefined)
    .then(() => {
      if (running === move) {
        running = null;
        document.documentElement.style.cursor = "";
      }
      unname();
    });
  // A move cut short by the next one is no error.
  move.ready.then(moveOnGpu).catch(() => undefined);
};

/** As the sidebar of the other themes opens (Rail.tsx). */
const FOLD_MS = 220;

/**
 * Folds the list of channels to its pictures, or opens it. The panel's width really changes and the page beside it follows, live: a
 * view transition would fade between two pictures of the page, and Home would flicker. Pressed again on the way, it turns back from
 * where it is. `alongside` is what else has to change in the same step.
 */
export function foldSidePanel(open: boolean, alongside?: () => void): void {
  const panel = document.querySelector<HTMLElement>("[data-side-panel]");
  const before = panel?.offsetWidth;
  flushSync(() => {
    updateSettings({ sidePanelOpen: open });
    alongside?.();
  });
  if (!panel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const animation of panel.getAnimations()) animation.cancel();
  if (panel.offsetWidth === before) return;
  // The first frame only: it ends at the panel's own width, also when that is being dragged.
  panel.animate([{ width: `${before}px`, offset: 0 }], { duration: FOLD_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
}

/** Once the panel stands still, also when it was turned back on the way. */
export async function sidePanelSettled(): Promise<void> {
  const moving = () => document.querySelector("[data-side-panel]")?.getAnimations()[0];
  for (let fold = moving(); fold; fold = moving()) await fold.finished.catch(() => undefined);
}

export function toggleSidePanel(): void {
  foldSidePanel(!useSettings.getState().sidePanelOpen);
}
