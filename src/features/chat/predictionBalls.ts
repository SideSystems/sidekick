/** The most balls the container holds; beyond this many points a ball stands for more than one. */
export const BALL_CAP = 220;

/**
 * Balls for the points on one outcome: a ball per point while there are few points, then
 * the same split of at most {@link BALL_CAP} balls (at least one for an outcome anyone bet on).
 */
export function ballsFor(amount: number, total: number): number {
  if (amount <= 0 || total <= 0) return 0;
  const scale = total <= BALL_CAP ? 1 : BALL_CAP / total;
  return Math.max(1, Math.round(amount * scale));
}
