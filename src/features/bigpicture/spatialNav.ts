export type Direction = "left" | "right" | "up" | "down";

export interface NavRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Weight of the sideways offset against the distance travelled: a tile straight ahead wins over a nearer one off to the side. */
const CROSS_WEIGHT = 2.2;

/** Something in the same row (or column) as the pressed key is always preferred, however far, over anything off to the side. */
const OFF_AXIS_PENALTY = 100_000;

const center = (r: NavRect) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });

/** The nearest candidate in the pressed direction, or -1 when nothing lies that way. */
export function pickNext(from: NavRect, candidates: readonly NavRect[], direction: Direction): number {
  const horizontal = direction === "left" || direction === "right";
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  const origin = center(from);
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((rect, index) => {
    const c = center(rect);
    const main = (horizontal ? c.x - origin.x : c.y - origin.y) * sign;
    if (main <= 1) return;
    const cross = Math.abs(horizontal ? c.y - origin.y : c.x - origin.x);
    // Edge to edge along the travel axis, so a wide tile far away is not judged by its centre alone.
    const gap = horizontal
      ? sign > 0
        ? rect.left - from.right
        : from.left - rect.right
      : sign > 0
        ? rect.top - from.bottom
        : from.top - rect.bottom;
    const overlaps = horizontal ? rect.top < from.bottom && rect.bottom > from.top : rect.left < from.right && rect.right > from.left;
    const score = (overlaps ? 0 : OFF_AXIS_PENALTY) + Math.max(0, gap) + main * 0.25 + cross * CROSS_WEIGHT;
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}
