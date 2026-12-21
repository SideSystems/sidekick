/** Volume moves in steps of 5 %, and a first press lands on the nearest multiple of 5 in that direction (72 % → 75 % up, 70 % down). */
export const VOLUME_STEP_PERCENT = 5;

/** The 0–1 volume after one keyboard step up (1) or down (-1) from `volume`. */
export function steppedVolume(volume: number, direction: 1 | -1): number {
  const percent = Math.round(volume * 100);
  const next =
    direction === 1
      ? (Math.floor(percent / VOLUME_STEP_PERCENT) + 1) * VOLUME_STEP_PERCENT
      : (Math.ceil(percent / VOLUME_STEP_PERCENT) - 1) * VOLUME_STEP_PERCENT;
  return Math.min(100, Math.max(0, next)) / 100;
}
