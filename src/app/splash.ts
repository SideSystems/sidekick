/** The loading screen lives in index.html so it is on screen before any script runs; this takes it away once the app is ready. */
const FADE_MS = 280;

let dismissed = false;

export function dismissSplash(): void {
  if (dismissed) return;
  dismissed = true;
  const splash = document.getElementById("splash");
  if (!splash) return;
  // One frame after the app has drawn, so the fade shows the app and not an empty page.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      splash.classList.add("leaving");
      window.setTimeout(() => splash.remove(), FADE_MS + 40);
    }),
  );
}
