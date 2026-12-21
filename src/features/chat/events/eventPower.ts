/**
 * How big a celebration an event earns, as a number: 0 for none, about 1 for a raid-sized burst. Only the bigger events
 * throw confetti, so a busy chat does not turn into a firework show.
 */

const tier = (value: number, steps: ReadonlyArray<readonly [at: number, power: number]>): number => {
  let power = 0;
  for (const [at, p] of steps) if (value >= at) power = p;
  return power;
};

/** Subs gifted at once. */
export const giftPower = (count: number): number =>
  tier(count, [
    [5, 0.5],
    [10, 0.8],
    [25, 1.1],
    [50, 1.5],
  ]);

/** A resub's months: a year is the first milestone. */
export const resubPower = (months: number): number =>
  tier(months, [
    [12, 0.6],
    [24, 0.9],
    [36, 1.2],
  ]);

/** A Kicks gift's amount. */
export const kicksPower = (amount: number): number =>
  tier(amount, [
    [100, 0.5],
    [500, 0.8],
    [1_000, 1.1],
    [5_000, 1.5],
  ]);

/** A raid's viewers: every raid celebrates, and a big one more. */
export const raidPower = (viewers: number): number =>
  tier(viewers, [
    [0, 0.7],
    [50, 1],
    [500, 1.3],
  ]);

/** A new subscriber: a small puff, never a burst. */
export const NEW_SUB_POWER = 0.35;
