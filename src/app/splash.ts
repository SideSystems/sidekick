import { call } from "@/lib/ipc";

/** The loading screen lives in index.html so it is on screen before any script runs; this takes it away once the app is ready. */
const FADE_MS = 280;
/** The SIDEKICK theme's mark takes this long to fly to the title bar. */
const FLY_MS = 560;

let dismissed = false;

export function dismissSplash(): void {
  if (dismissed) return;
  dismissed = true;
  void call("page_stage", { shown: true }).catch(() => undefined);
  const splash = document.getElementById("splash");
  if (!splash) return;
  const fade = () => {
    splash.classList.add("leaving");
    window.setTimeout(() => splash.remove(), FADE_MS + 40);
  };
  // One frame after the app has drawn, so the fade shows the app and not an empty page.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!canFly()) return fade();
      // A start faster than the mark's own motion (index.html) waits for its end: cut off half closed it looks like a fault.
      const motion = document.getElementById("side-mark")!.getAnimations({ subtree: true });
      void Promise.allSettled(motion.map((part) => part.finished)).then(() => flyToTitleBar(splash) || fade());
    }),
  );
}

/** Only the SIDEKICK theme's main window has a mark to land on; the chat's own window, an error at start or reduced motion just fade. */
function canFly(): boolean {
  return (
    document.documentElement.dataset.theme === "sidekick" &&
    document.getElementById("side-mark") !== null &&
    document.querySelector("[data-side-mark]") !== null &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Moves the mark to its place in the title bar while the app shows under it. The place stays empty until it lands, then the wordmark
 * comes out from behind it. False when there is nowhere to fly.
 */
function flyToTitleBar(splash: HTMLElement): boolean {
  const mark = document.getElementById("side-mark");
  const target = document.querySelector<HTMLElement>("[data-side-mark]");
  if (!mark || !target) return false;
  const from = mark.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (from.width === 0 || to.width === 0) return false;
  const x = to.left + to.width / 2 - from.left - from.width / 2;
  const y = to.top + to.height / 2 - from.top - from.height / 2;
  splash.style.pointerEvents = "none";
  splash.animate([{ backgroundColor: "#0a0a0b" }, { backgroundColor: "#0a0a0b00" }], { duration: 300, fill: "forwards" });
  const word = target.nextElementSibling;
  target.style.visibility = "hidden";
  const flight = mark.animate([{ transform: "none" }, { transform: `translate(${x}px, ${y}px) scale(${to.width / from.width})` }], {
    duration: FLY_MS,
    easing: "cubic-bezier(0.32, 0.72, 0, 1)",
    fill: "forwards",
  });
  word?.animate(
    [
      { opacity: 0, transform: "translateX(-10px)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: 320, delay: FLY_MS - 160, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
  );
  const land = () => {
    target.style.visibility = "";
    splash.remove();
  };
  flight.finished.then(land, land);
  return true;
}
