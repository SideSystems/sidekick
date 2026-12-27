/** Three columns of the panel are about 130 px wide: at these limits a tile is 73 to 325 px tall. */
const WIDEST = 16 / 9;
const TALLEST = 0.4;

/** Width over height of a picture's tile: its own shape, except that a very wide or tall picture is cropped instead of shown as a thin strip. */
export function tileRatio(width: number, height: number): number {
  if (!(width > 0 && height > 0)) return 1;
  return Math.min(WIDEST, Math.max(TALLEST, width / height));
}
