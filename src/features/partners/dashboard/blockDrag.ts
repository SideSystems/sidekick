/** The sums behind dragging on the grid. Coordinates are those of the unscaled grid's own pixels, whatever the preview is scaled to. */
import { COLS } from "../layout/grid";

export const GAP = 12;
export const ROW = 56;

/** The cell under a point; outside of the grid, the nearest one. */
export function cellAt(
  point: { x: number; y: number },
  grid: { left: number; top: number; width: number },
  rowHeights: readonly number[],
): { x: number; y: number } {
  const column = Math.floor(((point.x - grid.left) / (grid.width + GAP)) * COLS);
  let end = grid.top;
  let y = 0;
  for (; y < rowHeights.length - 1; y++) {
    end += rowHeights[y]! + GAP;
    if (point.y < end) break;
  }
  return { x: Math.max(0, Math.min(COLS - 1, column)), y };
}

/** The grid as it is on the screen: how much it is scaled, and the heights of its rows. */
export function measureGrid(grid: HTMLElement) {
  const box = grid.getBoundingClientRect();
  const width = grid.offsetWidth;
  const scale = box.width / width || 1;
  return {
    width,
    scale,
    column: (width + GAP) / COLS,
    rows: getComputedStyle(grid).gridTemplateRows.split(" ").map(parseFloat),
    /** A point of the window in the grid's own pixels; read again each time, because the preview scrolls. */
    at: (x: number, y: number) => {
      const now = grid.getBoundingClientRect();
      return { x: (x - now.left) / scale, y: (y - now.top) / scale };
    },
  };
}
