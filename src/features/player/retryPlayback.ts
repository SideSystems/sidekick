/**
 * "Try again": has a fresh address looked up first (a signed one runs out after about an hour), then opens the player again, with
 * the old address when there is no new one.
 */
export async function retryPlayback(refresh: (() => Promise<unknown>) | undefined, remount: () => void): Promise<void> {
  if (refresh) await refresh().catch(() => undefined);
  remount();
}
