/** Where the blade crosses the screen, as parts of its width: in at the top right, out at the bottom left. */
const TOP = 0.78;
const BOTTOM = 0.22;
/** The dark reaches this far past the screen, in parts of it, so its outer edges stay out of sight as the halves slide away. */
const BLEED = 0.5;

type Point = readonly [x: number, y: number];
const polygon = (points: readonly Point[]) => `polygon(${points.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(", ")})`;

/** A sheet of `w` × `h` cut in two along a diagonal through its middle, as clip paths. `angle`: of the cut, in degrees. */
export function slash(w: number, h: number) {
  const dx = (BOTTOM - TOP) * w;
  const edge = [-BLEED, 1 + BLEED].map((at): Point => [TOP * w + dx * at, h * at]);
  const side = (x: number) => polygon([...edge, [x, h * (1 + BLEED)], [x, -h * BLEED]]);
  return {
    left: side(-w * BLEED),
    right: side(w * (1 + BLEED)),
    angle: (Math.atan2(h, dx) * 180) / Math.PI,
    length: Math.hypot(dx, h),
  };
}

const FRAMES = 60;
/** How far the leaf swings on its way down, in radians: a little over one and a half swings. */
const SWING = 10;
/** Where the light comes from: above, a little left, in front. */
const LIGHT = [-0.35, -0.6, 0.72] as const;
const RAD = Math.PI / 180;

/**
 * The fall of the leaf to the middle of the screen, as keyframes: it swings from side to side like a pendulum, dips through the
 * middle of each swing and hangs at its ends, banking into it, and slows down until it all but stands still. It starts close to
 * the lens, big and out of focus. `body` moves it, `plate` turns it, `halves` fold along its stem, each with its own light.
 */
export function leafFall() {
  const body: Keyframe[] = [];
  const plate: Keyframe[] = [];
  const halves: [Keyframe[], Keyframe[]] = [[], []];
  for (let i = 0; i <= FRAMES; i++) {
    /** What is left of the way, from 1 to 0. */
    const left = (1 - i / FRAMES) ** 1.6;
    const swing = Math.PI / 2 - left * SWING;
    const x = (5 + 20 * left) * Math.sin(swing) - 5 * (1 - left);
    const y = -74 * left + (4 + 5 * left) * Math.cos(swing) ** 2;
    body.push({
      transform: `translate(${x.toFixed(2)}vmin, ${y.toFixed(2)}vh) scale(${(1 + 1.6 * left ** 2).toFixed(3)})`,
      filter: `blur(${(8 * left ** 2).toFixed(2)}px)`,
    });
    const bank = -(14 + 36 * left) * Math.sin(swing);
    const pitch = 18 + 48 * left ** 0.7 + 14 * left * Math.sin(swing * 1.3);
    const spin = -16 - 250 * left;
    plate.push({ transform: `rotateZ(${bank.toFixed(2)}deg) rotateX(${pitch.toFixed(2)}deg) rotateZ(${spin.toFixed(2)}deg)` });
    const fold = 16 + 18 * left * (1 + Math.sin(swing * 2));
    halves.forEach((frames, side) => {
      const turn = side ? -fold : fold;
      const facing = Math.abs(light(turn * RAD, spin * RAD, pitch * RAD, bank * RAD));
      frames.push({ transform: `rotateY(${turn.toFixed(2)}deg)`, filter: `brightness(${(0.25 + facing).toFixed(3)})` });
    });
  }
  return { body, plate, halves };
}

/** How squarely a leaf turned this way (rotateZ(bank) rotateX(pitch) rotateZ(spin) rotateY(fold)) faces the light. */
function light(fold: number, spin: number, pitch: number, bank: number): number {
  const a = Math.sin(fold);
  const z = Math.cos(fold);
  const x1 = a * Math.cos(spin);
  const y1 = a * Math.sin(spin);
  const y2 = y1 * Math.cos(pitch) - z * Math.sin(pitch);
  const z2 = y1 * Math.sin(pitch) + z * Math.cos(pitch);
  const x3 = x1 * Math.cos(bank) - y2 * Math.sin(bank);
  const y3 = x1 * Math.sin(bank) + y2 * Math.cos(bank);
  return x3 * LIGHT[0] + y3 * LIGHT[1] + z2 * LIGHT[2];
}

/** The ink the blade throws off, in px along the cut (`x`) and across it (`y`), from where it starts to how far it flies. */
export function inkDrops(length: number, rand: () => number = Math.random) {
  return Array.from({ length: 38 }, () => {
    const force = rand() ** 2;
    const across = (rand() - 0.5) * 2;
    const dx = 50 + 330 * force;
    const dy = across * (30 + 130 * force);
    const size = 2 + 7 * rand() ** 3;
    return {
      x: (rand() ** 1.5 - 0.3) * 0.5 * length,
      y: across * 8,
      dx,
      dy,
      turn: Math.atan2(dy, dx) / RAD,
      width: size * (1.2 + 2.4 * force),
      height: size,
    };
  });
}
