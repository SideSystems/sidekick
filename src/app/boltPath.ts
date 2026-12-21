export type Point = [number, number];

/** A jagged line from a to b (midpoint displacement), with a shorter branch off it most of the time, as an SVG path. */
export function boltPath(a: Point, b: Point, rough: number, random: () => number = Math.random): string {
  const jag = (p: Point, q: Point, depth: number, out: Point[]) => {
    if (depth === 0) {
      out.push(q);
      return;
    }
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy) || 1;
    const off = (random() - 0.5) * rough * len;
    // Pushed sideways off the line, perpendicular to it.
    const mid: Point = [(p[0] + q[0]) / 2 - (dy / len) * off, (p[1] + q[1]) / 2 + (dx / len) * off];
    jag(p, mid, depth - 1, out);
    jag(mid, q, depth - 1, out);
  };
  const line = (points: Point[]) => "M" + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L");
  const main: Point[] = [a];
  jag(a, b, 6, main);
  let d = line(main);
  if (random() < 0.7) {
    const from = main[Math.floor(main.length * (0.3 + random() * 0.4))] ?? a;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (random() < 0.5 ? -0.7 : 0.7);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) * (0.25 + random() * 0.25);
    const branch: Point[] = [from];
    jag(from, [from[0] + Math.cos(angle) * length, from[1] + Math.sin(angle) * length], 4, branch);
    d += " " + line(branch);
  }
  return d;
}
