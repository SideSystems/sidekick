/**
 * Kick's chat rate limit: 5 messages per 5 s (10 for
 * moderators and the broadcaster), or 1 per interval in slow mode.
 */
export interface RateLimit {
  max: number;
  windowMs: number;
}

export function rateLimitFor(moderator: boolean, slowModeSeconds: number | null): RateLimit {
  if (slowModeSeconds && !moderator) return { max: 1, windowMs: slowModeSeconds * 1000 };
  return { max: moderator ? 10 : 5, windowMs: 5000 };
}

/** Messages still available now, and when the next one frees up (ms from now; 0 when full). */
export function rateState(sentAt: readonly number[], limit: RateLimit, now: number): { available: number; rechargeMs: number } {
  const recent = sentAt.filter((t) => now - t < limit.windowMs);
  const available = Math.max(0, limit.max - recent.length);
  const oldest = recent[0];
  return { available, rechargeMs: oldest === undefined ? 0 : Math.max(0, limit.windowMs - (now - oldest)) };
}
