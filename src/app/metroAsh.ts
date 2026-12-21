import { platform } from "@/lib/platform";
import { skyBudget } from "./starSky";
import { ART_H, ART_W, artScale, leafBudget } from "./leafFall";

/**
 * The particles of the Metro 2039 theme (MetroScene.tsx), in the units of its key art (1600 × 900, covering the window from the
 * top left) like the Ghost of Tsushima leaves. The art is split in two: fire on the left, frozen Moscow on the right. One wind
 * blows from the cold into the fire: snow drifts in from the right and melts away before the middle, embers rise from the
 * burning ground and are swept up and left, and chips of the soldier's shoulder break off and fly with them, as in the art.
 */

/** Behind the page, and in front of everything. */
export type AshLayer = "back" | "front";
export const ASH_LAYERS: readonly AshLayer[] = ["back", "front"];

const FLAKES = 120;
/** Every so many flakes one falls close to the lens: big and out of focus. */
const FRONT_EVERY = 24;
/** Embers born a second on the burning side, and chips breaking off the shoulder. */
const EMBER_RATE = 16;
const CHIP_RATE = 2.2;
const MAX_CHIPS = 16;
/** The shoulder that breaks apart, in art units. */
const SHOULDER = { x0: 540, x1: 720, y0: 150, y1: 300 };

export interface Flake {
  layer: AshLayer;
  x: number;
  y: number;
  /** Distance: 0 far, 1 at the lens. */
  z: number;
  r: number;
  phase: number;
}

export interface Ember {
  layer: AshLayer;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  life: number;
  phase: number;
}

export interface Chip {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  size: number;
  /** The corners' distances from its middle, around it at equal angles: a ragged shard. */
  shape: number[];
  age: number;
  life: number;
}

/** How cold it is at `x` of the visible art `w`: 1 where the snow falls, 0 in the fire. */
export const coldAt = (x: number, w: number) => Math.min(1, Math.max(0, (x - w * 0.44) / (w * 0.2)));

/** The motion, without the drawing. `w` and `h`: the part of the art the window shows. */
export class AshSim {
  flakes: Flake[] = [];
  embers: Ember[] = [];
  chips: Chip[] = [];
  time = 0;
  w = ART_W;
  h = ART_H;

  constructor(private readonly rand: () => number = Math.random) {
    for (let i = 0; i < FLAKES; i++) {
      const flake = this.flake(i % FRONT_EVERY === 5);
      // The first ones are already all over the cold side.
      flake.y = this.between(-20, this.h);
      this.flakes.push(flake);
    }
  }

  step(dt: number): void {
    const { w, h } = this;
    const time = (this.time += dt);
    // Gusts from the right, now and then a strong one.
    const wind = 0.8 + 0.3 * Math.sin(time * 0.37) + 0.6 * Math.max(0, Math.sin(time * 0.19 + 2)) ** 3;

    this.flakes.forEach((f, i) => {
      const near = 0.4 + f.z;
      f.x -= (14 + 26 * wind) * near * dt;
      f.x += Math.sin(time * 1.1 + f.phase) * 9 * near * dt;
      f.y += (18 + 30 * f.z) * dt * (1 + 0.15 * Math.sin(time * 0.8 + f.phase));
      if (f.y > h + 30 || coldAt(f.x, w) <= 0) this.flakes[i] = this.flake(f.layer === "front");
    });

    let born = this.rand() < dt * EMBER_RATE ? 1 : 0;
    while (born--) {
      const front = this.rand() < 0.06;
      this.embers.push({
        layer: front ? "front" : "back",
        x: this.between(-40, w * 0.46),
        y: this.between(h * 0.5, h + 30),
        vx: -this.between(8, 50),
        vy: -this.between(26, 80),
        r: front ? this.between(3.5, 6) : this.between(0.6, 2.1),
        age: 0,
        life: this.between(2.2, 5.5),
        phase: this.between(0, 6.3),
      });
    }

    if (this.chips.length < MAX_CHIPS && this.rand() < dt * CHIP_RATE) {
      const n = 5 + Math.floor(this.rand() * 3);
      this.chips.push({
        x: this.between(SHOULDER.x0, SHOULDER.x1),
        y: this.between(SHOULDER.y0, SHOULDER.y1),
        vx: -this.between(30, 120),
        vy: -this.between(5, 55),
        rot: this.between(0, 6.3),
        spin: this.between(-3, 3),
        size: this.between(3, 11),
        shape: Array.from({ length: n }, () => this.between(0.45, 1)),
        age: 0,
        life: this.between(2.5, 5),
      });
    }

    this.chips = this.chips.filter((c) => (c.age += dt) < c.life);
    for (const c of this.chips) {
      c.vx -= 6 * wind * dt;
      c.vy += 4 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spin * dt;
      // A glowing crumb now and then off its edge.
      if (this.rand() < dt * 3) {
        this.embers.push({
          layer: "back",
          x: c.x,
          y: c.y,
          vx: c.vx * 0.3,
          vy: -this.between(10, 30),
          r: this.between(0.5, 1.4),
          age: 0,
          life: this.between(0.8, 1.8),
          phase: this.between(0, 6.3),
        });
      }
    }

    this.embers = this.embers.filter((e) => (e.age += dt) < e.life);
    for (const e of this.embers) {
      e.x += (e.vx * wind + Math.sin(time * 2.7 + e.phase) * 14) * dt;
      e.y += (e.vy + Math.cos(time * 2.1 + e.phase) * 12) * dt;
    }
  }

  /** A new flake coming in from above or, less often, from the right. */
  private flake(front: boolean): Flake {
    const { w, h } = this;
    const z = front ? this.between(0.88, 1) : this.rand() ** 1.6 * 0.75;
    const above = this.rand() < 0.7;
    return {
      layer: front ? "front" : "back",
      x: above ? this.between(w * 0.5, w + 120) : w + this.between(10, 60),
      y: above ? this.between(-40, -10) : this.between(0, h * 0.7),
      z,
      r: front ? this.between(5, 8) : 0.7 + z * 2.4,
      phase: this.between(0, 6.3),
    };
  }

  private between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }
}

function surface(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return [canvas, canvas.getContext("2d")!];
}

function radial(stops: Array<[number, string]>): HTMLCanvasElement {
  const [canvas, g] = surface(64);
  const light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, color] of stops) light.addColorStop(at, color);
  g.fillStyle = light;
  g.fillRect(0, 0, 64, 64);
  return canvas;
}

/** Draws the snow, embers and chips on the canvases it is given, each sized to its own box. Call `stop()` when done. */
export class AshFall {
  private readonly sim = new AshSim();
  private readonly layers: Array<{ name: AshLayer; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; cleared: boolean }> = [];
  private readonly glow = radial([
    [0, "rgba(255,150,60,.8)"],
    [0.35, "rgba(255,90,20,.25)"],
    [1, "rgba(255,60,0,0)"],
  ]);
  private readonly snow = radial([
    [0, "rgba(235,242,255,.95)"],
    [0.45, "rgba(220,230,250,.45)"],
    [1, "rgba(210,225,250,0)"],
  ]);
  private readonly observer: ResizeObserver;
  private readonly reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private frameMs = leafBudget(platform, document.hasFocus());
  /** Canvas pixels per unit of the art. */
  private scale = 1;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private stopped = false;

  private onFocusChange = () => {
    this.frameMs = leafBudget(platform, document.hasFocus());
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

  /** `covered`: whether the page has scrolled over the picture; only what is in front of it is drawn then. */
  constructor(
    canvases: Partial<Record<AshLayer, HTMLCanvasElement | null>>,
    private readonly covered: () => boolean,
  ) {
    for (const name of ASH_LAYERS) {
      const canvas = canvases[name];
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) this.layers.push({ name, canvas, ctx, cleared: true });
    }
    // Embers and chips already in the air at the start.
    for (let i = 0; i < 120; i++) this.sim.step(1 / 30);
    this.observer = new ResizeObserver(() => this.layout());
    if (this.layers[0]) this.observer.observe(this.layers[0].canvas);
    this.layout();
    if (this.reduce) return;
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
    // 2 ms of slack, or a display running at just the wanted rate would lose every other frame.
    const elapsed = now - this.last;
    if (elapsed < this.frameMs - 2) {
      this.schedule(this.frameMs - elapsed - 2);
      return;
    }
    this.sim.step(Math.min(0.1, elapsed / 1000));
    this.last = now;
    this.draw();
    this.schedule(Math.max(0, this.frameMs - 4));
  };

  private layout(): void {
    const box = this.layers[0]?.canvas;
    const w = box?.clientWidth ?? 0;
    const h = box?.clientHeight ?? 0;
    if (!w || !h) return;
    const dpr = Math.min(1.5, skyBudget(platform, window.devicePixelRatio || 1).dpr);
    const s = artScale(w, h);
    this.scale = s * dpr;
    this.sim.w = w / s;
    this.sim.h = h / s;
    for (const layer of this.layers) {
      layer.canvas.width = Math.round(w * dpr);
      layer.canvas.height = Math.round(h * dpr);
      layer.cleared = true;
    }
    this.draw();
  }

  private draw(): void {
    const { sim, scale, glow, snow } = this;
    const covered = this.covered();
    for (const layer of this.layers) {
      const { name, canvas, ctx: g } = layer;
      if (covered && name !== "front") {
        if (!layer.cleared) {
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, canvas.width, canvas.height);
          layer.cleared = true;
        }
        continue;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, canvas.width, canvas.height);
      layer.cleared = false;
      const blur = name === "front";

      for (const f of sim.flakes) {
        if (f.layer !== name) continue;
        // It thins out as it drifts towards the fire.
        const a = coldAt(f.x, sim.w) * (blur ? 0.55 : 0.35 + 0.6 * f.z);
        if (a <= 0.01) continue;
        const r = f.r * (blur ? 3.2 : 2.2);
        g.setTransform(scale, 0, 0, scale, f.x * scale, f.y * scale);
        g.globalAlpha = a;
        g.drawImage(snow, -r, -r, r * 2, r * 2);
      }

      if (name === "back") {
        for (const c of sim.chips) {
          const t = c.age / c.life;
          const size = c.size * (1 - 0.6 * t);
          g.setTransform(
            Math.cos(c.rot) * scale,
            Math.sin(c.rot) * scale,
            -Math.sin(c.rot) * scale,
            Math.cos(c.rot) * scale,
            c.x * scale,
            c.y * scale,
          );
          g.globalAlpha = Math.min(1, c.age * 4) * (1 - t * t);
          g.beginPath();
          c.shape.forEach((d, i) => {
            const turn = (i / c.shape.length) * Math.PI * 2;
            g.lineTo(Math.cos(turn) * d * size, Math.sin(turn) * d * size);
          });
          g.closePath();
          g.fillStyle = "#17110d";
          g.fill();
          // Lit by the fire it flies into.
          g.lineWidth = 0.8;
          g.strokeStyle = "rgba(255,140,60,.55)";
          g.stroke();
        }
      }

      g.globalCompositeOperation = "lighter";
      for (const e of sim.embers) {
        if (e.layer !== name) continue;
        const t = e.age / e.life;
        g.setTransform(scale, 0, 0, scale, e.x * scale, e.y * scale);
        g.globalAlpha = Math.min(1, e.age * 5) * (1 - t) * (0.65 + 0.35 * Math.sin(e.age * 16 + e.phase));
        const halo = e.r * (blur ? 7 : 5);
        g.drawImage(glow, -halo, -halo, halo * 2, halo * 2);
        if (blur) continue;
        g.fillStyle = t < 0.35 ? "#fff0c0" : t < 0.7 ? "#ffa64d" : "#e2531f";
        g.beginPath();
        g.ellipse(0, 0, e.r * 1.25, e.r * 0.75, -0.6, 0, 6.3);
        g.fill();
      }
      g.globalCompositeOperation = "source-over";
    }
  }
}
