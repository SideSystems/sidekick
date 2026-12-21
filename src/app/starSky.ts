/**
 * The night sky theme's sky: a quiet, realistic night drawn on a canvas. The sky turns slowly round a pole above the window,
 * a few stars twinkle slowly, and now and then a shooting star or a satellite crosses. Tuned with the user on a design board
 * (fewer twinkling stars, slow flicker, plain dots that do not shimmer while drifting); keep those choices when changing it.
 */

import { platform, type Platform } from "@/lib/platform";

/** Star colours stay close to white; a real sky is only faintly blue or warm. */
type Tint = "255,255,255" | "214,226,255" | "255,226,191";

/** A star that never changes brightness: position round the pole, colour, alpha and dot size (px). */
export interface FaintStar {
  r: number;
  a: number;
  col: Tint;
  al: number;
  q: number;
}

/** A brighter star; `amp` > 0 makes it twinkle (three slow waves at frequencies `f`, phases `p`). */
export interface Star {
  r: number;
  a: number;
  col: Tint;
  al: number;
  /** Halo size in px; the dot is a quarter of it. */
  d: number;
  glow: boolean;
  amp: number;
  f: [number, number, number];
  p: [number, number, number];
}

interface HazeBlob {
  x: number;
  y: number;
  r: number;
  al: number;
}

interface Tree {
  x: number;
  height: number;
  width: number;
}

export interface SkyLayout {
  pole: { x: number; y: number; rMax: number };
  /** The slice of angles round the pole the window shows. */
  aMin: number;
  aMax: number;
  faint: FaintStar[];
  stars: Star[];
  haze: HazeBlob[];
  trees: Tree[];
  /** Where the horizon runs (below the window without one). */
  horizonY: number;
}

/** Seeded random numbers (mulberry32), so the sky is the same every start. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tint(rand: () => number): Tint {
  const u = rand();
  return u < 0.68 ? "255,255,255" : u < 0.88 ? "214,226,255" : "255,226,191";
}

/** Rotation speed in rad/s: a few degrees a minute, slow enough to stay calm. */
export const DRIFT = 0.6 * 0.003;

/** The whole sky for a window of `w` × `h` CSS px, without drawing anything. */
export function makeSky(w: number, h: number, horizon: boolean): SkyLayout {
  const rand = rng(20261208);
  const area = (w * h) / (1440 * 900);
  const horizonY = horizon ? h * 0.86 : h * 1.2;

  // Stars are kept as radius + angle round the pole, so turning the sky is adding to the angle.
  const px = w * 0.5;
  const py = -h * 0.8;
  const rMin = -py;
  const rMax = Math.max(Math.hypot(px, h - py), Math.hypot(w - px, h - py));
  const corners = [Math.atan2(0 - py, 0 - px), Math.atan2(0 - py, w - px), Math.atan2(h - py, 0 - px), Math.atan2(h - py, w - px)];
  const ring = (Math.PI * (rMax * rMax - rMin * rMin)) / (w * h);
  const polar = (x: number, y: number) => ({ r: Math.hypot(x - px, y - py), a: Math.atan2(y - py, x - px) });
  const anywhere = () => ({ r: Math.sqrt(rMin * rMin + rand() * (rMax * rMax - rMin * rMin)), a: rand() * Math.PI * 2 });
  // The Milky Way: a diagonal band from bottom left to top right, extended past the window for when the sky turns.
  const band = (u: number) => ({ x: -0.1 * w + u * 1.2 * w, y: 1.05 * h - u * 1.15 * h });

  const haze: HazeBlob[] = [];
  for (let i = 0; i < 230; i++) {
    const p = band(rand() * 1.6 - 0.3);
    const r = (0.03 + rand() * 0.08) * Math.max(w, h);
    haze.push({ x: p.x + (rand() - 0.5) * 0.1 * w, y: p.y + (rand() - 0.5) * 0.1 * h, r, al: 0.008 + rand() * 0.014 });
  }

  // Faint stars keep a fixed brightness; about a third gather along the Milky Way.
  const faint: FaintStar[] = [];
  const fine = () => ({ col: tint(rand), al: 0.18 + Math.pow(rand(), 2) * 0.4, q: 0.9 + rand() * 0.6 });
  const inBand = Math.round(0.35 * 2000 * area * 1.6);
  for (let i = 0; i < inBand; i++) {
    const p = band(rand() * 1.6 - 0.3);
    const k = (rand() + rand() + rand() - 1.5) * 0.14 * h;
    const o = polar(p.x + k * 0.6, p.y + k);
    if (o.r > rMin && o.r < rMax) faint.push({ ...o, ...fine() });
  }
  const spread = Math.round(0.65 * 2000 * area * ring);
  for (let i = 0; i < spread; i++) faint.push({ ...anywhere(), ...fine() });
  // Grouped by colour, so drawing switches fill colour only twice.
  faint.sort((x, y) => (x.col < y.col ? -1 : x.col > y.col ? 1 : 0));

  // Brighter stars: most hold steady; only a few, mostly the brightest, twinkle slowly.
  const stars: Star[] = [];
  const count = Math.round(300 * area * ring);
  for (let i = 0; i < count; i++) {
    const m = Math.pow(rand(), 3.2);
    const bright = rand() < 0.04;
    const lively = bright || rand() < 0.045;
    stars.push({
      ...anywhere(),
      col: tint(rand),
      al: bright ? 0.85 + rand() * 0.15 : 0.3 + m * 0.55,
      d: (bright ? 1.3 + rand() * 0.7 : 0.55 + m * 0.75) * 6.5,
      glow: bright,
      amp: lively ? 0.25 + rand() * 0.15 : 0,
      f: [0.2 + rand() * 0.3, 0.45 + rand() * 0.45, 0.8 + rand() * 0.6],
      p: [rand() * 7, rand() * 7, rand() * 7],
    });
  }

  // Pine silhouettes along the horizon, in clusters.
  const trees: Tree[] = [];
  if (horizon) {
    for (let x = -10; x < w + 10; x += 3 + rand() * 9) {
      const cluster = Math.sin((x / w) * 7.3) * 0.5 + 0.5;
      if (rand() > 0.35 + cluster * 0.6) continue;
      const height = (0.02 + Math.pow(rand(), 1.5) * 0.06) * h * (0.5 + cluster);
      trees.push({ x, height, width: height * (0.22 + rand() * 0.1) });
    }
  }

  return {
    pole: { x: px, y: py, rMax },
    aMin: Math.min(...corners) - 0.03,
    aMax: Math.max(...corners) + 0.03,
    faint,
    stars,
    haze,
    trees,
    horizonY,
  };
}

/** A star's alpha at time `t` (s); `low` is how far down the window it is (0 top, 1 bottom): stars twinkle more low down. */
export function starAlpha(star: Star, t: number, low: number): number {
  if (star.amp === 0) return star.al;
  // Three incommensurate waves give an irregular flicker instead of a pulse.
  const n =
    (Math.sin(t * star.f[0] + star.p[0]) + 0.6 * Math.sin(t * star.f[1] + star.p[1]) + 0.35 * Math.sin(t * star.f[2] + star.p[2])) / 1.95;
  const k = Math.min(0.95, star.amp * (0.7 + 0.6 * low));
  return star.al * (1 - k * (0.5 + 0.5 * n));
}

interface Meteor {
  x: number;
  y: number;
  ang: number;
  side: number;
  dx: number;
  dy: number;
  len: number;
  speed: number;
  age: number;
  life: number;
  bright: number;
}

/**
 * Frame budget and pixel ratio for the sky canvas. On Linux (WebKitGTK/Cairo 2D canvas), capping at 15 fps and 1× DPR
 * cuts pixel throughput up to 8× on HiDPI screens while the slow star drift looks the same; when unfocused (Wayland
 * rarely marks covered windows hidden), drop to 4 fps to keep background GPU/CPU light.
 */
export function skyBudget(p: Platform = platform, devicePixelRatio = 1, focused = true): { frameMs: number; dpr: number } {
  if (p === "linux") return { frameMs: focused ? 1000 / 15 : 250, dpr: 1 };
  return { frameMs: 1000 / 30, dpr: Math.min(2, devicePixelRatio || 1) };
}

/** Draws and animates the sky on `canvas`, sized to the canvas's box. Call `stop()` when done. */
export class StarSky {
  private ctx: CanvasRenderingContext2D | null = null;
  private sky: SkyLayout | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private bg: HTMLCanvasElement | null = null;
  private haze: HTMLCanvasElement | null = null;
  private fg: HTMLCanvasElement | null = null;
  private sprites = new Map<Tint, HTMLCanvasElement>();
  private sparkles = new Map<Tint, HTMLCanvasElement>();
  private t = 0;
  private meteors: Meteor[] = [];
  private pending: { at: number; m: Meteor } | null = null;
  private nextMeteor = 1.5;
  private sat: { x: number; y: number; vx: number; vy: number } | null = null;
  private nextSat = 14;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private stopped = false;
  private readonly observer: ResizeObserver;
  private readonly reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private frameMs = skyBudget(platform, 1, document.hasFocus()).frameMs;

  private onFocusChange = () => {
    this.frameMs = skyBudget(platform, 1, document.hasFocus()).frameMs;
  };

  private onVisibilityChange = () => {
    if (this.stopped) return;
    if (document.hidden) {
      this.cancelScheduled();
    } else {
      this.last = performance.now();
      this.schedule(0);
    }
  };

  private cancelScheduled(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(waitMs: number): void {
    if (this.stopped || document.hidden) return;
    this.cancelScheduled();
    if (waitMs > 4) {
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.stopped && !document.hidden) this.raf = requestAnimationFrame(this.loop);
      }, waitMs);
    } else {
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly horizon: boolean,
  ) {
    this.observer = new ResizeObserver(() => {
      this.layout();
      if (this.reduce) this.still();
    });
    this.observer.observe(canvas);
    this.layout();
    if (this.reduce) {
      this.still();
      return;
    }
    window.addEventListener("focus", this.onFocusChange);
    window.addEventListener("blur", this.onFocusChange);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.last = performance.now();
    if (!document.hidden) this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    this.cancelScheduled();
    this.observer.disconnect();
    window.removeEventListener("focus", this.onFocusChange);
    window.removeEventListener("blur", this.onFocusChange);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }

  private loop = (now: number) => {
    this.raf = 0;
    if (this.stopped || document.hidden) return;
    const elapsed = now - this.last;
    if (elapsed < this.frameMs - 2) {
      this.schedule(this.frameMs - elapsed - 2);
      return;
    }
    this.update(Math.min(0.1, elapsed / 1000));
    this.last = now;
    this.draw();
    this.schedule(Math.max(0, this.frameMs - 4));
  };

  /** Soft round star: bright core, short halo. With `spikes`, four thin fading rays make it a tiny sparkle. */
  private sprite(col: Tint, spikes = false): HTMLCanvasElement {
    const s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d")!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, spikes ? 18 : 32);
    r.addColorStop(0, `rgba(${col},1)`);
    r.addColorStop(0.12, `rgba(${col},0.9)`);
    r.addColorStop(0.3, `rgba(${col},0.22)`);
    r.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    if (spikes) {
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const ray = g.createLinearGradient(32 - 32 * dx, 32 - 32 * dy, 32 + 32 * dx, 32 + 32 * dy);
        ray.addColorStop(0, `rgba(${col},0)`);
        ray.addColorStop(0.5, `rgba(${col},0.75)`);
        ray.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = ray;
        if (dx) g.fillRect(0, 30.5, 64, 3);
        else g.fillRect(30.5, 0, 3, 64);
      }
    }
    return s;
  }

  private layout(): void {
    const cv = this.canvas;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    const { dpr } = skyBudget(platform, window.devicePixelRatio || 1);
    // The observer also reports the first size, which the constructor has already laid out.
    if (this.sky && w === this.w && h === this.h && dpr === this.dpr) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.ctx = cv.getContext("2d");
    const sky = makeSky(w, h, this.horizon);
    this.sky = sky;
    for (const col of ["255,255,255", "214,226,255", "255,226,191"] as const) {
      this.sprites.set(col, this.sprite(col));
      this.sparkles.set(col, this.sprite(col, true));
    }

    // Fixed backdrop: the sky's gradient and, with a horizon, the faint glow of distant towns above it.
    const bg = document.createElement("canvas");
    bg.width = cv.width;
    bg.height = cv.height;
    const b = bg.getContext("2d")!;
    b.scale(dpr, dpr);
    const grad = b.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#000000");
    grad.addColorStop(0.6, "#020306");
    grad.addColorStop(1, this.horizon ? "#0a0b10" : "#05070d");
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);
    if (this.horizon) {
      const glow = b.createLinearGradient(0, sky.horizonY - h * 0.28, 0, sky.horizonY);
      glow.addColorStop(0, "rgba(70,64,80,0)");
      glow.addColorStop(1, "rgba(70,64,80,0.16)");
      b.fillStyle = glow;
      b.fillRect(0, sky.horizonY - h * 0.28, w, h * 0.28);
    }
    this.bg = bg;

    // The Milky Way haze at quarter resolution (it is blurry anyway), turning with the stars.
    const { x: px, y: py, rMax } = sky.pole;
    const q = 4;
    const hz = document.createElement("canvas");
    hz.width = hz.height = Math.ceil((2 * rMax) / q);
    const z = hz.getContext("2d")!;
    z.scale(1 / q, 1 / q);
    z.translate(rMax - px, rMax - py);
    z.globalCompositeOperation = "lighter";
    for (const blob of sky.haze) {
      const g = z.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r);
      g.addColorStop(0, `rgba(190,196,214,${blob.al})`);
      g.addColorStop(1, "rgba(190,196,214,0)");
      z.fillStyle = g;
      z.fillRect(blob.x - blob.r, blob.y - blob.r, blob.r * 2, blob.r * 2);
    }
    // A light blur hides the gradient dithering that would show once the haze is scaled up.
    const soft = document.createElement("canvas");
    soft.width = soft.height = hz.width;
    const sc = soft.getContext("2d")!;
    sc.filter = "blur(2px)";
    sc.drawImage(hz, 0, 0);
    this.haze = soft;

    // The treeline, drawn over the stars.
    this.fg = null;
    if (this.horizon) {
      const fg = document.createElement("canvas");
      fg.width = cv.width;
      fg.height = cv.height;
      const f = fg.getContext("2d")!;
      f.scale(dpr, dpr);
      const ground = (x: number) => sky.horizonY + Math.sin((x / w) * 5.1 + 1) * h * 0.012 + Math.sin((x / w) * 11.3) * h * 0.006;
      f.fillStyle = "#000000";
      f.beginPath();
      f.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) f.lineTo(x, ground(x));
      f.lineTo(w, h);
      f.closePath();
      f.fill();
      for (const { x, height: th, width: tw } of sky.trees) {
        const gy = ground(x) + 2;
        f.beginPath();
        f.moveTo(x, gy - th);
        for (let k = 1; k <= 4; k++) {
          const yy = gy - th + (th * k) / 4.4;
          const ww = (tw * k) / 4;
          f.lineTo(x + ww, yy);
          f.lineTo(x + ww * 0.45, yy);
        }
        f.lineTo(x + tw * 0.15, gy);
        f.lineTo(x - tw * 0.15, gy);
        for (let k = 4; k >= 1; k--) {
          const yy = gy - th + (th * k) / 4.4;
          const ww = (tw * k) / 4;
          f.lineTo(x - ww * 0.45, yy);
          f.lineTo(x - ww, yy);
        }
        f.closePath();
        f.fill();
      }
      this.fg = fg;
    }
    this.draw();
  }

  /** Shooting stars: thin and quick, mostly heading down. `follow`: a second one from the same direction. */
  private spawnMeteor(follow?: Meteor): Meteor {
    const r = Math.random;
    const { w, h } = this;
    const side = follow ? follow.side : r() < 0.5 ? 1 : -1;
    const ang = follow ? follow.ang + (r() - 0.5) * 0.12 : (0.35 + r() * 0.55) * (side > 0 ? 1 : -1) + (side > 0 ? 0 : Math.PI);
    const m: Meteor = {
      x: follow ? follow.x + (r() - 0.5) * w * 0.25 : w * (0.1 + r() * 0.8),
      y: follow ? follow.y + (r() - 0.5) * h * 0.15 : h * (0.04 + r() * 0.5),
      ang,
      side,
      dx: Math.cos(ang),
      dy: Math.sin(ang),
      len: 80 + r() * 140,
      speed: 700 + r() * 600,
      age: 0,
      life: 0.4 + r() * 0.5,
      bright: 0.55 + r() * 0.45,
    };
    this.meteors.push(m);
    return m;
  }

  private update(dt: number): void {
    if (!this.w) return;
    this.t += dt;
    if ((this.nextMeteor -= dt) <= 0) {
      const m = this.spawnMeteor();
      if (Math.random() < 0.18) this.pending = { at: this.t + 0.3 + Math.random() * 0.9, m };
      this.nextMeteor = 3 + Math.random() * 7;
    }
    if (this.pending && this.t >= this.pending.at) {
      this.spawnMeteor(this.pending.m);
      this.pending = null;
    }
    let write = 0;
    for (let i = 0; i < this.meteors.length; i++) {
      const m = this.meteors[i]!;
      m.age += dt;
      if (m.age < m.life) this.meteors[write++] = m;
    }
    this.meteors.length = write;
    // A satellite now and then: a faint dot drifting steadily across.
    if (!this.sat && (this.nextSat -= dt) <= 0) {
      const ltr = Math.random() < 0.5;
      this.sat = {
        x: ltr ? -10 : this.w + 10,
        y: this.h * (0.1 + Math.random() * 0.4),
        vx: (ltr ? 1 : -1) * (22 + Math.random() * 14),
        vy: (Math.random() - 0.3) * 8,
      };
    }
    if (this.sat) {
      this.sat.x += this.sat.vx * dt;
      this.sat.y += this.sat.vy * dt;
      if (this.sat.x < -20 || this.sat.x > this.w + 20) {
        this.sat = null;
        this.nextSat = 35 + Math.random() * 50;
      }
    }
  }

  private draw(): void {
    const c = this.ctx;
    const sky = this.sky;
    if (!c || !sky || !this.bg || !this.haze) return;
    const white = this.sprites.get("255,255,255")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.drawImage(this.bg, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalCompositeOperation = "lighter";
    const P = sky.pole;
    const rot = this.t * DRIFT;
    c.save();
    c.translate(P.x, P.y);
    c.rotate(rot);
    c.drawImage(this.haze, -P.rMax, -P.rMax, 2 * P.rMax, 2 * P.rMax);
    c.restore();
    const TAU = Math.PI * 2;
    // The star's angle on screen now, or null when it is outside the slice of sky the window shows.
    const at = (a0: number) => {
      let a = (a0 + rot) % TAU;
      if (a > Math.PI) a -= TAU;
      else if (a <= -Math.PI) a += TAU;
      return a >= sky.aMin && a <= sky.aMax ? a : null;
    };
    // Filled circles, not scaled sprites: their coverage stays the same while the sky drifts, so they do not shimmer.
    // The radius is the square's side × 0.564 (same area), so the brightness matches the tuned squares.
    const dot = (x: number, y: number, q: number) => {
      c.beginPath();
      c.arc(x, y, q * 0.564, 0, TAU);
      c.fill();
    };
    // Batch faint stars into quantized alpha/tint buckets so thousands of dots become ~12 GPU fills instead of 4,000+.
    const buckets = new Map<string, { col: Tint; al: number; pts: number[] }>();
    for (const s of sky.faint) {
      const a = at(s.a);
      if (a === null) continue;
      const al = Math.round(s.al * 8) / 8;
      const key = `${s.col}:${al}`;
      let b = buckets.get(key);
      if (!b) {
        b = { col: s.col, al, pts: [] };
        buckets.set(key, b);
      }
      b.pts.push(P.x + s.r * Math.cos(a), P.y + s.r * Math.sin(a), s.q * 0.564);
    }
    let fill = "";
    for (const b of buckets.values()) {
      if (b.col !== fill) {
        fill = b.col;
        c.fillStyle = `rgb(${fill})`;
      }
      c.globalAlpha = b.al;
      c.beginPath();
      const pts = b.pts;
      for (let i = 0; i < pts.length; i += 3) {
        const x = pts[i]!;
        const y = pts[i + 1]!;
        const r = pts[i + 2]!;
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, TAU);
      }
      c.fill();
    }
    for (const s of sky.stars) {
      const a = at(s.a);
      if (a === null) continue;
      const x = P.x + s.r * Math.cos(a);
      const y = P.y + s.r * Math.sin(a);
      const al = starAlpha(s, this.t, y / this.h);
      const q = s.d / 3.6;
      // Only the brightest get a soft halo with tiny rays.
      if (s.glow) {
        const d = s.d * 1.6;
        c.globalAlpha = al * 0.8;
        c.drawImage(this.sparkles.get(s.col)!, x - d / 2, y - d / 2, d, d);
      }
      c.globalAlpha = al;
      c.fillStyle = `rgb(${s.col})`;
      dot(x, y, q);
    }
    if (this.sat) {
      c.globalAlpha = 0.5;
      c.drawImage(white, this.sat.x - 3.5, this.sat.y - 3.5, 7, 7);
    }
    c.globalAlpha = 1;
    for (const m of this.meteors) {
      const p = m.age / m.life;
      const env = Math.sin(Math.PI * Math.min(1, p * 1.15)) * m.bright;
      const hx = m.x + m.dx * m.speed * m.age;
      const hy = m.y + m.dy * m.speed * m.age;
      const len = m.len * Math.min(1, 0.35 + p * 1.6);
      const tx = hx - m.dx * len;
      const ty = hy - m.dy * len;
      const g = c.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.75, `rgba(225,235,255,${0.35 * env})`);
      g.addColorStop(1, `rgba(255,255,255,${0.95 * env})`);
      c.strokeStyle = g;
      c.lineWidth = 1.1;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(tx, ty);
      c.lineTo(hx, hy);
      c.stroke();
      c.globalAlpha = 0.7 * env;
      c.drawImage(white, hx - 4, hy - 4, 8, 8);
      c.globalAlpha = 1;
    }
    c.globalCompositeOperation = "source-over";
    if (this.fg) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(this.fg, 0, 0);
    }
  }

  /** Reduced motion: one still frame with a single shooting star frozen mid-flight. */
  private still(): void {
    if (!this.w) return;
    this.meteors = [];
    const m = this.spawnMeteor();
    m.age = m.life * 0.5;
    this.draw();
  }
}
