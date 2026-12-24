/**
 * Keeps the screen from turning off until the returned function is called. The browser does so by itself for a playing `<video>`,
 * but knows nothing of what mpv plays. It drops the lock while the window is hidden, so it is asked again after that.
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
        if (stopped) release();
      },
      () => undefined,
    );
  };
  ask();
  document.addEventListener("visibilitychange", ask);
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", ask);
    release();
  };
}
