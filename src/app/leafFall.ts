import { platform, type Platform } from "@/lib/platform";
import { skyBudget } from "./starSky";

/**
 * The falling maple leaves of the Ghost of Tsushima theme (TsushimaScene.tsx). Everything is in the units of its key art
 * (1600 × 900, scaled to cover the window from the top left), so the leaves keep their place in the picture at any size.
 * Left of the samurai the leaves are whole; past him they catch fire and burn away, as they do in the art.
 */
export const ART_W = 1600;
export const ART_H = 900;

/** How much the art is scaled to cover a box. */
export const artScale = (w: number, h: number) => Math.max(w / ART_W, h / ART_H);

/** Behind the samurai, between him and the page, and in front of everything. */
export type Layer = "back" | "mid" | "front";
export const LAYERS: readonly Layer[] = ["back", "mid", "front"];

const LEAVES = 36;
/** Every so many leaves one falls close to the lens: big and out of focus. */
const FRONT_EVERY = 15;
/** The atlas (public/themes/tsushima/leaves.webp): a leaf a row, whole and then four stages of burning. */
const CELL = 200;
const STAGES = 5;
const ROWS = 6;
/** The drawn maples twice as often as the two leaves cut from the art. */
const KINDS = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5];

export interface Leaf {
  front: boolean;
  layer: Layer;
  x: number;
  y: number;
  /** Distance: 0 far, 1 at the lens. */
  z: number;
  size: number;
  kind: number;
  rot: number;
  spin: number;
  flip: number;
  flipV: number;
  sway: number;
  swayV: number;
  /** Where it catches fire, how far the fire has taken hold (0 to 1), and how long it has burned of how long it will. */
  fire: number;
  burn: number;
  age: number;
  life: number;
}

interface Spark {
  layer: Layer;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  life: number;
  phase: number;
}

/** The leaves' and sparks' motion, without the drawing. `w` and `h`: the part of the art the window shows. */
export class LeafSim {
  readonly leaves: Leaf[] = [];
  sparks: Spark[] = [];
  time = 0;
  w = ART_W;
  h = ART_H;

  constructor(private readonly rand: () => number = Math.random) {
    for (let i = 0; i < LEAVES; i++) {
      const leaf = this.spawn(i % FRONT_EVERY === 7);
      // The first ones are already all over the picture, those past the samurai burning.
      leaf.x = this.between(150, this.w);
      leaf.y = this.between(-60, this.h * 0.8);
      if (leaf.x > leaf.fire && !leaf.front) {
        leaf.burn = 1;
        leaf.age = this.between(0, 3);
      }
      this.leaves.push(leaf);
    }
  }

  step(dt: number): void {
    const { rand, w, h } = this;
    const time = (this.time += dt);
    const wind = 0.75 + 0.35 * Math.sin(time * 0.43) + 0.5 * Math.max(0, Math.sin(time * 0.21 + 1)) ** 3;
    this.leaves.forEach((l, i) => {
      const near = 0.45 + l.z;
      // It swings like a pendulum: fastest and sinking through the middle, hanging at the ends, banked into the swing.
      const swing = time * l.swayV + l.sway;
      const through = Math.cos(swing);
      const broad = Math.abs(Math.cos(l.flip));
      l.x += (66 * wind + 74 * through) * near * dt;
      // Edge-on it drops, flat it glides.
      l.y += (12 + 22 * (1 - broad) + 52 * through * through) * near * dt;
      // It rocks with the swing, and only a gust tumbles it right over.
      l.flip += (l.flipV * (0.15 + 1.6 * Math.max(0, wind - 0.95)) + 0.9 * l.swayV * Math.sin(swing)) * dt;
      l.rot += (l.spin * 0.6 - 0.6 * l.swayV * through) * dt;
      if (l.x > l.fire && !l.front) {
        l.burn = Math.min(1, l.burn + dt / 0.8);
        l.age += dt;
        if (rand() < dt * 5 * (1 - l.age / l.life)) {
          this.sparks.push({
            layer: l.layer,
            x: l.x + this.between(-0.3, 0.3) * l.size,
            y: l.y + this.between(-0.3, 0.3) * l.size,
            vx: this.between(20, 70),
            vy: this.between(-34, 12),
            r: this.between(0.7, 2) * (0.6 + l.z),
            age: 0,
            life: this.between(0.9, 2.6),
            phase: this.between(0, 6),
          });
        }
      }
      if (l.x > w + 120 || l.y > h + 120 || l.age > l.life) this.leaves[i] = this.spawn(l.front);
    });
    // Embers drifting in the dark on the right.
    if (rand() < dt * 3) {
      this.sparks.push({
        layer: "back",
        x: this.between(w * 0.62, w),
        y: this.between(0, h * 0.55),
        vx: this.between(10, 50),
        vy: this.between(-26, 16),
        r: this.between(0.6, 1.8),
        age: 0,
        life: this.between(1.5, 4),
        phase: this.between(0, 6),
      });
    }
    this.sparks = this.sparks.filter((p) => (p.age += dt) < p.life);
    for (const p of this.sparks) {
      p.x += (p.vx * wind + Math.sin(time * 3 + p.phase) * 16) * dt;
      p.y += (p.vy + Math.cos(time * 2.3 + p.phase) * 14) * dt;
    }
  }

  /** A new leaf coming in from above or, less often, from the left. */
  private spawn(front: boolean): Leaf {
    const { rand, w, h } = this;
    const z = front ? this.between(0.86, 1) : rand() ** 1.5 * 0.8;
    const above = rand() < 0.55;
    return {
      front,
      layer: front ? "front" : z < 0.42 ? "back" : "mid",
      x: above ? this.between(60, w * 0.6) : this.between(-90, -60),
      y: above ? -90 : this.between(0, h * 0.5),
      z,
      size: front ? this.between(84, 120) : 24 + z * 62,
      kind: KINDS[Math.floor(rand() * KINDS.length)]!,
      rot: this.between(0, 6.28),
      spin: this.between(-0.5, 0.5),
      flip: this.between(0, 6.28),
      flipV: this.between(0.9, 2.3) * (rand() < 0.5 ? -1 : 1),
      sway: this.between(0, 6.28),
      swayV: this.between(1.1, 2),
      fire: w * this.between(0.56, 0.8),
      burn: 0,
      age: 0,
      life: this.between(3.5, 6),
    };
  }

  private between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }
}

/** Falling leaves need a smoother motion than the slow night sky: 60 fps while the window is in use, the sky's budget otherwise. */
export function leafBudget(p: Platform, focused: boolean): number {
  return p !== "linux" && focused ? 1000 / 60 : skyBudget(p, 1, focused).frameMs;
}

/** A leaf as cut, its shaded underside, and both out of focus for the ones at the lens. */
interface Sprite {
  lit: HTMLCanvasElement;
  dark: HTMLCanvasElement;
  soft: HTMLCanvasElement;
  softDark: HTMLCanvasElement;
}

const SPRITE = 100;

/** Draws the leaves on the canvases it is given, each sized to its own box. Call `stop()` when done. */
export class LeafFall {
  private readonly sim = new LeafSim();
  private readonly layers: Array<{ name: Layer; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; cleared: boolean }> = [];
  private sprites: Sprite[] = [];
  private readonly glow = makeGlow();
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

  /** `covered`: whether the page has scrolled over the picture; only the leaves in front of it are drawn then. */
  constructor(
    canvases: Partial<Record<Layer, HTMLCanvasElement | null>>,
    private readonly covered: () => boolean,
  ) {
    for (const name of LAYERS) {
      const canvas = canvases[name];
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) this.layers.push({ name, canvas, ctx, cleared: true });
    }
    // A leaf mid-flight at the start, not thirty-six just let go.
    for (let i = 0; i < 90; i++) this.sim.step(1 / 30);
    this.observer = new ResizeObserver(() => this.layout());
    const atlas = new Image();
    atlas.src = "/themes/tsushima/leaves.webp";
    void atlas
      .decode()
      .then(() => {
        if (this.stopped) return;
        this.sprites = bake(atlas);
        if (this.layers[0]) this.observer.observe(this.layers[0].canvas);
        this.layout();
        if (this.reduce) return;
        window.addEventListener("focus", this.onFocusChange);
        window.addEventListener("blur", this.onFocusChange);
        document.addEventListener("visibilitychange", this.onVisibilityChange);
        this.last = performance.now();
        if (!document.hidden) this.schedule(0);
      })
      // No leaves then; the picture stands on its own.
      .catch(() => undefined);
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
    // Three window-sized canvases: 1.5× is as sharp as small moving leaves need.
    const dpr = Math.min(1.5, skyBudget(platform, window.devicePixelRatio || 1).dpr);
    const s = artScale(w, h);
    this.scale = s * dpr;
    this.sim.w = w / s;
    this.sim.h = h / s;
    for (const layer of this.layers) {
      layer.canvas.width = Math.round(w * dpr);
      layer.canvas.height = Math.round(h * dpr);
      layer.ctx.imageSmoothingQuality = "medium";
      layer.cleared = true;
    }
    this.draw();
  }

  private draw(): void {
    const { sim, scale, sprites, glow } = this;
    const { time } = sim;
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

      for (const l of sim.leaves) {
        if (l.layer !== name) continue;
        const c = Math.cos(l.flip);
        const size = (l.size / CELL) * scale;
        // Turning over: the leaf narrows to its edge and shows its darker underside.
        const thin = Math.sign(c || 1) * Math.max(0.12, Math.abs(c));
        const shade = c < 0 ? 0.75 : (1 - Math.abs(c)) * 0.6;
        const cos = Math.cos(l.rot) * size;
        const sin = Math.sin(l.rot) * size;
        g.setTransform(cos, sin, -sin * thin, cos * thin, l.x * scale, l.y * scale);
        const put = (cell: number, alpha: number) => {
          const sprite = sprites[cell];
          if (alpha <= 0.01 || !sprite) return;
          g.globalAlpha = alpha;
          g.drawImage(l.front ? sprite.soft : sprite.lit, -CELL / 2, -CELL / 2, CELL, CELL);
          g.globalAlpha = alpha * shade * (cell % STAGES ? 0.4 : 1);
          g.drawImage(l.front ? sprite.softDark : sprite.dark, -CELL / 2, -CELL / 2, CELL, CELL);
        };
        const gone = l.age / l.life;
        const row = l.kind * STAGES;
        if (!l.burn) {
          put(row, 1);
          continue;
        }
        const at = Math.min(STAGES - 1.001, gone * (STAGES - 1) * 1.05 + l.burn * 0.25);
        const stage = Math.floor(at);
        const end = 1 - Math.max(0, gone - 0.85) / 0.15;
        put(row + stage + 1, end);
        put(row + stage, (1 - (at - stage)) * end);
        const flicker = 0.5 + 0.3 * Math.sin(time * 11 + l.sway) + 0.2 * Math.sin(time * 23 + l.rot);
        g.globalCompositeOperation = "lighter";
        if (stage && sprites[row + stage]) {
          g.globalAlpha = 0.22 * flicker * end;
          g.drawImage(sprites[row + stage]!.lit, -CELL / 2, -CELL / 2, CELL, CELL);
        }
        g.setTransform(scale, 0, 0, scale, l.x * scale, l.y * scale);
        g.globalAlpha = Math.max(0, 0.55 * flicker * l.burn * end);
        g.drawImage(glow, -l.size * 0.8, -l.size * 0.8, l.size * 1.6, l.size * 1.6);
        g.globalCompositeOperation = "source-over";
      }

      g.globalCompositeOperation = "lighter";
      for (const p of sim.sparks) {
        if (p.layer !== name) continue;
        const t = p.age / p.life;
        g.setTransform(scale, 0, 0, scale, p.x * scale, p.y * scale);
        g.globalAlpha = Math.min(1, p.age * 6) * (1 - t) * (0.7 + 0.3 * Math.sin(p.age * 18 + p.phase));
        g.drawImage(glow, -p.r * 5, -p.r * 5, p.r * 10, p.r * 10);
        g.fillStyle = t < 0.35 ? "#ffe0a0" : t < 0.7 ? "#ff9a45" : "#e0481c";
        g.beginPath();
        g.ellipse(0, 0, p.r * 1.3, p.r * 0.7, -0.3, 0, 6.3);
        g.fill();
      }
      g.globalCompositeOperation = "source-over";
    }
  }
}

function surface(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return [canvas, canvas.getContext("2d")!];
}

/** The atlas cut into cells, scaled down once with good smoothing: an edge-on leaf drawn straight from it would be jagged. */
function bake(atlas: HTMLImageElement): Sprite[] {
  const cut = (cell: number, blur: boolean, dark: boolean) => {
    const [canvas, g] = surface(SPRITE);
    g.imageSmoothingQuality = "high";
    if (blur) g.filter = "blur(3.5px)";
    g.drawImage(atlas, (cell % STAGES) * CELL, Math.floor(cell / STAGES) * CELL, CELL, CELL, 0, 0, SPRITE, SPRITE);
    if (dark) {
      g.filter = "none";
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = "rgb(0 0 0 / 0.55)";
      g.fillRect(0, 0, SPRITE, SPRITE);
    }
    return canvas;
  };
  return Array.from({ length: ROWS * STAGES }, (_, cell) => ({
    lit: cut(cell, false, false),
    dark: cut(cell, false, true),
    soft: cut(cell, true, false),
    softDark: cut(cell, true, true),
  }));
}

function makeGlow(): HTMLCanvasElement {
  const [canvas, g] = surface(64);
  const light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, "rgba(255,120,36,.75)");
  light.addColorStop(0.35, "rgba(255,80,16,.24)");
  light.addColorStop(1, "rgba(255,50,0,0)");
  g.fillStyle = light;
  g.fillRect(0, 0, 64, 64);
  return canvas;
}
