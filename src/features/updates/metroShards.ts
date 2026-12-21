/**
 * The Metro 2039 announcement's logo comes flying together from shards (MetroWelcome.tsx): its box cut into a grid whose
 * corners are shaken loose, so neighbours share their edges and the pieces fit with no gap. In % of the logo's box.
 */

export type Point = readonly [number, number];

export interface Piece {
  points: Point[];
  /** Where it flies in from (in logo widths), how far it turns on the way (deg), and when it sets off (ms). */
  dx: number;
  dy: number;
  turn: number;
  delay: number;
}

export function logoPieces(cols: number, rows: number, rand: () => number = Math.random): Piece[] {
  const between = (a: number, b: number) => a + rand() * (b - a);
  // The grid's corners; the outer edge stays straight so no piece pokes past the box.
  const corners = Array.from({ length: rows + 1 }, (_, j) =>
    Array.from({ length: cols + 1 }, (_, i): Point => {
      const x = (i / cols) * 100 + (i > 0 && i < cols ? between(-0.35, 0.35) * (100 / cols) : 0);
      const y = (j / rows) * 100 + (j > 0 && j < rows ? between(-0.35, 0.35) * (100 / rows) : 0);
      return [x, y];
    }),
  );
  const pieces: Piece[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const points = [corners[j]![i]!, corners[j]![i + 1]!, corners[j + 1]![i + 1]!, corners[j + 1]![i]!];
      // Out from the middle and towards the viewer: the farther from the middle, the farther it comes from.
      const cx = (i + 0.5) / cols - 0.5;
      const cy = (j + 0.5) / rows - 0.5;
      const angle = Math.atan2(cy * 0.6, cx) + between(-0.5, 0.5);
      const far = between(0.9, 1.6);
      pieces.push({ points, dx: Math.cos(angle) * far, dy: Math.sin(angle) * far * 0.9, turn: between(-160, 160), delay: between(0, 380) });
    }
  }
  return pieces;
}

/** A polygon in % as CSS clip-path. */
export const polygon = (points: readonly Point[]) => `polygon(${points.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(",")})`;
