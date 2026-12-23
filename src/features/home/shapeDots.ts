export type Point = { x: number; y: number };

/** Points on an even, staggered grid inside whatever `paint` draws in a `w`×`h` box, with the colour under each. */
export function shapeDots(w: number, h: number, grid: number, paint: (g: CanvasRenderingContext2D) => void): (Point & { color: string })[] {
  const canvas = document.createElement("canvas");
  // Drawn at twice the size: thin strokes would fall between whole pixels.
  canvas.width = Math.ceil(w * 2);
  canvas.height = Math.ceil(h * 2);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g || !canvas.width || !canvas.height) return [];
  g.scale(2, 2);
  paint(g);
  const { data, width } = g.getImageData(0, 0, canvas.width, canvas.height);
  const points: (Point & { color: string })[] = [];
  for (let row = 0, y = grid / 2; y < h; row++, y += grid * 0.87) {
    for (let x = row % 2 ? grid : grid / 2; x < w; x += grid) {
      const i = (Math.floor(y * 2) * width + Math.floor(x * 2)) * 4;
      if ((data[i + 3] ?? 0) > 120) points.push({ x, y, color: `rgb(${data[i]} ${data[i + 1]} ${data[i + 2]})` });
    }
  }
  return points;
}
