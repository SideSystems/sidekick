import { shapeDots, type Point } from "@/features/home/shapeDots";
import { dotPainter, type Rgb } from "./dotPainter";

/** When each scene starts, in ms: dots, the logo they gather into, the heart it turns into, which draws itself together and bursts into the cards. */
export const SCENES = { dots: 0, logo: 500, heart: 2900, inhale: 5080, cards: 5500 } as const;
/** The heart beats in pairs; each beat sends a wave through the dots of the whole window. */
const BEATS = [1650, 1950, 4150, 4450];
/** After the show it goes on beating, quietly. */
const REST_MS = 3200;

const STEP_MS = 1000 / 120;
/** Between the dots of the field over the whole window. */
const GAP = 26;
const FIELD: Rgb = [0.42, 0.43, 0.48];
const PURPLE: Rgb = [0.66, 0.33, 1];
const GREEN: Rgb = [0.09, 0.94, 0.5];
const WAVE_SPEED = 0.95;
const WAVE_WIDTH = 85;

type Target = Point & { color: Rgb };
type Dot = Point & { vx: number; vy: number; to: Target; color: Rgb; freeUntil: number; fade: number };
type Wave = { at: number; power: number };

const rgb = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3).map((part) => Number(part) / 255) as unknown as Rgb;
const mix = (a: Rgb, b: Rgb, p: number): Rgb => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p];

async function load(src: string): Promise<HTMLImageElement> {
  const image = Object.assign(new Image(), { src });
  await image.decode();
  return image;
}

/** Where the logo and the heart stand in the window, and how large they are. */
export function stage(width: number, height: number): { x: number; y: number; size: number } {
  return { x: width / 2, y: height * 0.41, size: Math.min(720, height * 0.5, width * 0.7) };
}

export interface Show {
  /** Goes straight to the burst. */
  skip(): void;
  stop(): void;
}

/**
 * The dots of the supporters' announcement, over the whole window: they gather into the SideKick logo, which beats like a heart,
 * come apart, gather into the supporters' heart, and burst where the cards fly out, which `burstAt` tells.
 * Without WebGL nothing is drawn; the texts and the cards tell it on their own.
 */
export function startShow(canvas: HTMLCanvasElement, logoSrc: string, heartSrc: string, burstAt: () => Point): Show {
  let start = performance.now();
  let cancelled = false;
  let frame = 0;
  const painter = dotPainter(canvas);
  if (!painter) return { skip() {}, stop() {} };

  let w = 0;
  let h = 0;
  let centre = stage(window.innerWidth, window.innerHeight);
  let dots: Dot[] = [];
  let hearts: Target[] = [];
  let waves: Wave[] = [];
  /** What already happened, so that every turn of the show happens once. */
  let beat = 0;
  let turned = false;
  let inhaled = false;
  let burst = false;
  let nextRest = Infinity;
  const pointer = { x: -1e4, y: -1e4 };

  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    centre = stage(w, h);
    if (burst) Object.assign(centre, burstAt());
    painter.resize(w, h);
  };
  const onMove = (event: PointerEvent) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  };

  const thump = (time: number, power: number) => {
    waves.push({ at: time, power });
    for (const dot of dots) {
      dot.vx += ((dot.x - centre.x) / centre.size) * 4.5 * power;
      dot.vy += ((dot.y - centre.y) / centre.size) * 4.5 * power;
    }
  };

  const direct = (time: number) => {
    while (!burst && beat < BEATS.length && time >= BEATS[beat]!) thump(time, beat++ % 2 ? 0.75 : 1);
    if (!turned && time >= SCENES.heart) {
      turned = true;
      dots.forEach((dot, i) => {
        const angle = Math.atan2(dot.y - centre.y, dot.x - centre.x) + (Math.random() - 0.5) * 0.9;
        const speed = 3 + Math.random() * 11;
        dot.vx += Math.cos(angle) * speed;
        dot.vy += Math.sin(angle) * speed;
        dot.freeUntil = time + 140 + Math.random() * 420;
        dot.to = hearts[i % hearts.length]!;
      });
    }
    if (!inhaled && time >= SCENES.inhale) {
      inhaled = true;
      for (const dot of dots) dot.to = { ...dot.to, x: dot.to.x * 0.1, y: dot.to.y * 0.1 };
      // On the way to where the cards will be.
      Object.assign(centre, burstAt());
    }
    if (!burst && time >= SCENES.cards) {
      burst = true;
      nextRest = time + REST_MS;
      waves.push({ at: time, power: 2.6 }, { at: time + 130, power: 1.6 }, { at: time + 300, power: 0.8 });
      for (const dot of dots) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 5 + Math.random() ** 2 * 34;
        dot.vx = Math.cos(angle) * speed;
        dot.vy = Math.sin(angle) * speed;
        dot.fade = 0.35 + Math.random() * 0.75;
      }
    }
    if (time >= nextRest) {
      nextRest = time + REST_MS;
      waves.push({ at: time, power: 0.55 }, { at: time + 300, power: 0.4 });
    }
    waves = waves.filter((wave) => (time - wave.at) * WAVE_SPEED < w + h);
  };

  const move = (time: number) => {
    const pull = inhaled ? 0.05 : 0.018;
    for (const dot of dots) {
      if (burst) {
        dot.vx *= 0.966;
        dot.vy *= 0.966;
      } else if (time < dot.freeUntil) {
        dot.vx *= 0.955;
        dot.vy *= 0.955;
      } else {
        dot.vx = (dot.vx + (centre.x + dot.to.x - dot.x) * pull) * 0.87;
        dot.vy = (dot.vy + (centre.y + dot.to.y - dot.y) * pull) * 0.87;
        dot.color = mix(dot.color, dot.to.color, 0.05);
      }
      dot.x += dot.vx;
      dot.y += dot.vy;
    }
    if (burst) {
      for (const dot of dots) dot.fade -= STEP_MS / 2200;
      dots = dots.filter((dot) => dot.fade > 0);
    }
  };

  const draw = (time: number) => {
    const shown = Math.min(1, time / 900);
    const offsetX = (w % GAP) / 2;
    const offsetY = (h % GAP) / 2;
    for (let y = offsetY; y < h; y += GAP) {
      for (let x = offsetX; x < w; x += GAP) {
        const dx = x - centre.x;
        const dy = y - centre.y;
        const far = Math.hypot(dx, dy) || 1;
        let lit = 0;
        for (const wave of waves) {
          const front = (time - wave.at) * WAVE_SPEED;
          if (front <= 0) continue;
          const off = (far - front) / WAVE_WIDTH;
          if (off > -3 && off < 3) lit += wave.power * Math.exp(-off * off) * Math.max(0, 1 - front / (w * 0.75));
        }
        const near = Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / 150);
        const glow = Math.min(1, lit + near * 0.5);
        const push = lit * 16;
        const side = Math.min(1, Math.max(0, 0.5 + dx / (centre.size * 1.1)));
        const color = glow > 0.02 ? mix(FIELD, mix(PURPLE, GREEN, side), Math.min(1, glow * 3)) : FIELD;
        painter.dot(x + (dx / far) * push, y + (dy / far) * push, 0.95 + glow * 2.1, color, shown * (0.17 + glow * 0.83));
      }
    }
    const radius = (centre.size / 72) * 0.44;
    for (const dot of dots) painter.dot(dot.x, dot.y, radius, dot.color, Math.min(1, time / 500) * Math.min(1, dot.fade));
    painter.show(null);
  };

  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", onMove, { passive: true });

  void Promise.all([load(logoSrc), load(heartSrc)])
    .then(([logo, heart]) => {
      if (cancelled) return;
      const { size } = centre;
      const targets = (image: HTMLImageElement): Target[] =>
        shapeDots(size, size, size / 72, (g) => g.drawImage(image, 0, 0, size, size))
          .map((point) => ({ x: point.x - size / 2, y: point.y - size / 2, color: rgb(point.color) }))
          // Shuffled, so that every dot flies somewhere else.
          .sort(() => Math.random() - 0.5);
      const logos = targets(logo);
      hearts = targets(heart);
      const count = Math.max(logos.length, hearts.length);
      dots = Array.from({ length: burst ? 0 : count }, (_, i) => {
        // From all over the window, turning around the middle as they come.
        const angle = Math.random() * Math.PI * 2;
        const far = size * 0.6 + Math.random() * Math.max(w, h) * 0.6;
        const x = centre.x + Math.cos(angle) * far;
        const y = centre.y + Math.sin(angle) * far;
        const to = logos[i % logos.length]!;
        return {
          x,
          y,
          vx: -Math.sin(angle) * 12,
          vy: Math.cos(angle) * 12,
          to,
          color: FIELD,
          freeUntil: 120 + Math.random() * 620,
          fade: 1,
        };
      });
    })
    .catch(() => undefined);

  let last = start;
  frame = requestAnimationFrame(function tick(now) {
    // After a hiccup it goes on from where it was instead of catching up.
    last = Math.max(last, now - 50);
    direct(now - start);
    for (; last + STEP_MS <= now; last += STEP_MS) move(now - start);
    draw(now - start);
    frame = requestAnimationFrame(tick);
  });

  return {
    skip() {
      if (burst) return;
      start = performance.now() - SCENES.cards;
      waves = [];
      beat = BEATS.length;
      turned = inhaled = true;
      Object.assign(centre, burstAt());
    },
    stop() {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
    },
  };
}
