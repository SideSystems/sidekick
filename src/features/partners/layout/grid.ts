/** Where blocks stand on the partner's grid. Pure functions; the server checks the same bounds (server/api/_layout.js). */
export interface Spot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const COLS = 12;
export const MAX_ROWS = 28;
export const MAX_BLOCKS = 24;

const overlap = (a: Spot, b: Spot) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const byPlace = (a: Spot, b: Spot) => a.y - b.y || a.x - b.x;

/** Puts `moved` (one of `blocks`, or a new one) in its place and pushes down what it covers. Null when a block would leave the grid. */
export function place<T extends Spot>(blocks: readonly T[], moved: T): T[] | null {
  if (moved.x < 0 || moved.y < 0 || moved.x + moved.w > COLS || moved.y + moved.h > MAX_ROWS) return null;
  const placed: T[] = [moved];
  for (const block of blocks.filter((b) => b.id !== moved.id).sort(byPlace)) {
    let { y } = block;
    while (placed.some((p) => overlap(p, { ...block, y }))) y++;
    if (y + block.h > MAX_ROWS) return null;
    placed.push(y === block.y ? block : { ...block, y });
  }
  const byId = new Map(placed.map((b) => [b.id, b]));
  const kept = blocks.map((b) => byId.get(b.id) ?? b);
  return blocks.some((b) => b.id === moved.id) ? kept : [...kept, moved];
}

/** The first gap of this size, row by row. */
export function firstFree(blocks: readonly Spot[], size: { w: number; h: number }): { x: number; y: number } | null {
  for (let y = 0; y + size.h <= MAX_ROWS; y++)
    for (let x = 0; x + size.w <= COLS; x++) if (!blocks.some((b) => overlap(b, { id: "", x, y, ...size }))) return { x, y };
  return null;
}

/** The order of the blocks in a narrow window. */
export function readingOrder<T extends Spot>(blocks: readonly T[]): T[] {
  return [...blocks].sort(byPlace);
}
