import { logToFile } from "@/lib/logger";

const GESTURES = ["pointerdown", "keydown", "click"] as const;

/** Said once per run: it comes with every recording that starts by itself. */
let refusalLogged = false;

/**
 * Keeps the screen from turning off until the returned function is called. The browser does so by itself for a playing `<video>`,
 * but knows nothing of what mpv plays. It drops the lock while the window is hidden, so it is asked again after that. WebKit
 * refuses the first one unless the viewer has just clicked or pressed a key, so a refused one is asked for again when they do.
 */
export function keepScreenOn(): () => void {
  let stopped = false;
  let lock: WakeLockSentinel | null = null;
  const release = () => void lock?.release().catch(() => undefined);
  const ask = () => {
    if (document.hidden) return;
    // Missing in older WebKitGTK.
    const locks = navigator.wakeLock as WakeLock | undefined;
    locks?.request("screen").then(
      (got) => {
        release();
        lock = got;
        stopWaiting();
        if (stopped) release();
      },
      (error: unknown) => {
        if (!refusalLogged) logToFile("info", "screen lock refused, asking again at the next click or key:", String(error));
        refusalLogged = true;
        // One of several requests (a click is two gestures) may have been granted.
        if (stopped || lock?.released === false) return;
        for (const type of GESTURES) document.addEventListener(type, ask, { capture: true, passive: true });
      },
    );
  };
  const stopWaiting = () => {
    for (const type of GESTURES) document.removeEventListener(type, ask, { capture: true });
  };
  ask();
  document.addEventListener("visibilitychange", ask);
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", ask);
    stopWaiting();
    release();
  };
}
