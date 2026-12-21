import Lenis from "lenis";

/** Each frame eases this share of the way to the wheel's target: higher is snappier, lower glides longer. */
const LERP = 0.12;

const fixedCache = new WeakMap<HTMLElement, { fixed: boolean; at: number }>();

function isFixedPosition(node: HTMLElement): boolean {
  if (node.classList.contains("fixed") || node.style.position === "fixed") return true;
  const now = performance.now();
  const cached = fixedCache.get(node);
  if (cached && now - cached.at < 2000) return cached.fixed;
  const fixed = getComputedStyle(node).position === "fixed";
  fixedCache.set(node, { fixed, at: now });
  return fixed;
}

/**
 * Smooth, eased wheel scrolling everywhere. The window itself never scrolls here, each page owns
 * its scroller, so `allowNestedScroll: "smooth"` mounts a Lenis on whichever scroller the wheel is
 * over. Opt out with `data-lenis-prevent` (or `-wheel` where a handler owns the wheel, like volume).
 */
export function installSmoothScroll() {
  const lenis = new Lenis({
    autoRaf: true,
    lerp: LERP,
    allowNestedScroll: "smooth",
    // Lenis walks the DOM, so it would scroll the page under a fixed modal or popover; the browser
    // would not. Leave those to native scroll. (Adopted scrollers inherit `prevent`, not `virtualScroll`.)
    prevent: isFixedPosition,
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lenis.stop();
    else lenis.start();
  });
  return lenis;
}
