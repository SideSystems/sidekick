import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { openExternal } from "@/lib/open";
import { Button } from "@/components/Button";
import { SocialIcon } from "@/components/SocialIcon";
import { readPersisted, writePersisted } from "@/lib/persist";
import { t } from "@/i18n";
import { DISCORD_URL } from "./DiscordWelcome";

const STORAGE_KEY = "thanks-500-welcome";
/** One dot for each of them: the number is drawn with exactly this many. */
const USERS = 500;

const useThanks = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Where the thanks lead when they close: the Metro 2039 announcement (which goes on to the rest), or its preview. */
function next(preview: boolean): void {
  void import("./MetroWelcome").then((m) => (preview ? m.previewMetroWelcome() : m.offerMetroWelcome()));
}

/** Right after the release notes of the update that brought it: thanks for the first 500 users, once. */
export async function offerThanksWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useThanks.setState({ open: true, preview: false });
}

/** Opens the thanks to see how they look; remembers nothing. */
export function previewThanksWelcome(): void {
  useThanks.setState({ open: true, preview: true });
}

function close(join: boolean): void {
  const { preview } = useThanks.getState();
  useThanks.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (join) void openExternal(DISCORD_URL);
  next(preview);
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The theme's colours, so the celebration looks like the rest of the app whatever theme is on. */
function themeColors(el: Element): { signal: string; light: string; paper: string; amber: string } {
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    signal: read("--color-signal", "#53fc18"),
    light: read("--color-signal-hover", "#74ff42"),
    paper: read("--color-paper", "#eef1ef"),
    amber: read("--color-amber", "#f5b13d"),
  };
}

type ShapePoint = { x: number; y: number; color: string };

/** Exactly `count` points on an even, staggered grid inside whatever `paint` draws in a `w`×`h` box, each with the colour under it. */
function shapePoints(w: number, h: number, count: number, paint: (g: CanvasRenderingContext2D) => void): ShapePoint[] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  paint(g);
  const data = g.getImageData(0, 0, w, h).data;
  const at = (x: number, y: number) => (Math.round(y) * w + Math.round(x)) * 4;
  const inside = (x: number, y: number) => (data[at(x, y) + 3] ?? 0) > 150;

  // The widest grid that still has room for every dot, so they sit evenly spaced through the strokes.
  let points: { x: number; y: number }[] = [];
  for (let step = 14; step >= 1.5; step -= 0.25) {
    points = [];
    for (let row = 0, y = step / 2; y < h; row++, y += step * 0.87) {
      for (let x = step / 2 + (row % 2) * (step / 2); x < w; x += step) if (inside(x, y)) points.push({ x, y });
    }
    if (points.length >= count) break;
  }
  if (points.length === 0) return [];
  while (points.length > count) points.splice(Math.floor(Math.random() * points.length), 1);
  while (points.length < count) points.push({ ...points[Math.floor(Math.random() * points.length)]! });
  return points.map((p) => {
    const i = at(p.x, p.y);
    return { ...p, color: `rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})` };
  });
}

/** `text` set in the theme's display face, as large as fits. */
function paintText(text: string, font: string, w: number, h: number) {
  return (g: CanvasRenderingContext2D) => {
    let size = h * 0.92;
    g.font = `800 ${size}px ${font}`;
    const measured = g.measureText(text).width;
    if (measured > w * 0.9) size *= (w * 0.9) / measured;
    g.font = `800 ${size}px ${font}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2);
  };
}

/** A square image, as tall as the box, in its middle. */
function paintImage(image: HTMLImageElement, w: number, h: number) {
  return (g: CanvasRenderingContext2D) => g.drawImage(image, (w - h) / 2, 0, h, h);
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** A spark: a streak along its velocity while it flies, a round dot once it slows down. */
function drawSpark(ctx: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, r: number, color: string): void {
  if (vx * vx + vy * vy < 0.4) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - vx * 2.5, y - vy * 2.5);
  ctx.lineTo(x, y);
  ctx.stroke();
}

/** A rocket on its way up: a bright head with a tail that fades out behind it. */
function drawRocket(ctx: CanvasRenderingContext2D, x: number, y: number, tailX: number, tailY: number, color: string): void {
  const tail = ctx.createLinearGradient(tailX, tailY, x, y);
  tail.addColorStop(0, "transparent");
  tail.addColorStop(1, color);
  ctx.strokeStyle = tail;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(x, y);
  ctx.stroke();
}

type Dot = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  live: boolean;
  gatherAt: number;
  color: string;
  r: number;
  phase: number;
};

const RISE_MS = 620;
/** When the rocket under the character at `i` leaves the ground. */
const launchAt = (i: number) => 250 + i * 270;
/** How long the sparks of a burst fly free before they head for their place in the number. */
const FREE_MS = 520;

/**
 * A number made of `count` dots, one for each user. A rocket climbs from below under each character; each bursts into the
 * sparks that then gather into its character and twinkle. The pointer pushes the dots aside and they spring back. With `morph`,
 * at `morph.at` ms the dots burst again and gather into that square image, in its colours.
 */
export function DotNumber({
  text = String(USERS),
  count = USERS,
  morph,
}: {
  text?: string;
  count?: number;
  morph?: { src: string; at: number };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let cancelled = false;
    let frame = 0;
    const pointer = { x: -1e4, y: -1e4 };
    const onMove = (event: PointerEvent) => {
      // In the canvas's own pixels, also while a transform scales it on screen.
      const box = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - box.left) * canvas.offsetWidth) / box.width;
      pointer.y = ((event.clientY - box.top) * canvas.offsetHeight) / box.height;
    };
    const onLeave = () => {
      pointer.x = pointer.y = -1e4;
    };

    // The display face may still be loading; sampling the fallback would give the number the wrong shape.
    void Promise.all([document.fonts.ready, morph ? loadImage(morph.src).catch(() => null) : null]).then(([, image]) => {
      if (cancelled) return;
      const box = canvas.getBoundingClientRect();
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const colors = themeColors(canvas);
      const font = getComputedStyle(canvas).getPropertyValue("--font-display").trim() || "serif";
      const shapeH = Math.round(h * 0.78);
      const lift = (p: ShapePoint) => ({ ...p, y: p.y + h * 0.1 });
      const points = shapePoints(w, shapeH, count, paintText(text, font, w, shapeH)).map(lift);
      // Shuffled, so every dot flies somewhere else in the image.
      const imagePoints = (image ? shapePoints(w, shapeH, count, paintImage(image, w, shapeH)).map(lift) : []).sort(
        () => Math.random() - 0.5,
      );
      let morphed = false;
      const morphNow = (elapsed: number) => {
        morphed = true;
        dots.forEach((d, i) => {
          const target = imagePoints[i];
          if (!target) return;
          d.tx = target.x;
          d.ty = target.y;
          d.color = Math.random() < 0.08 ? colors.paper : target.color;
          const angle = Math.atan2(d.y - h / 2, d.x - w / 2) + (Math.random() - 0.5);
          const speed = 3 + Math.random() * 5;
          d.vx += Math.cos(angle) * speed;
          d.vy += Math.sin(angle) * speed;
          d.gatherAt = elapsed + FREE_MS * 0.7 + Math.random() * 420;
        });
      };
      const pick = () => {
        const roll = Math.random();
        return roll < 0.78 ? colors.signal : roll < 0.92 ? colors.light : colors.paper;
      };
      // Left to right, so splitting them by character count gives each rocket one character.
      points.sort((a, b) => a.x - b.x);
      const dots: Dot[] = points.map((p) => ({
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        tx: p.x,
        ty: p.y,
        live: false,
        gatherAt: 0,
        color: pick(),
        r: 1.5 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
      }));
      const share = Math.ceil(dots.length / text.length);
      const groups = [...text].map((_, i) => dots.slice(i * share, (i + 1) * share));
      const rockets = groups.map((group, i) => {
        const cx = group.reduce((sum, d) => sum + d.tx, 0) / Math.max(1, group.length);
        const cy = group.reduce((sum, d) => sum + d.ty, 0) / Math.max(1, group.length);
        return { x: cx, fromY: h + 12, toY: cy, at: launchAt(i), burst: false, group };
      });

      const draw = (now: number, twinkle: boolean) => {
        for (const d of dots) {
          if (!d.live) continue;
          ctx.globalAlpha = twinkle ? 0.82 + 0.18 * Math.sin(now / 420 + d.phase) : 1;
          drawSpark(ctx, d.x, d.y, d.vx, d.vy, d.r, d.color);
        }
        ctx.globalAlpha = 1;
      };

      if (reducedMotion()) {
        if (imagePoints.length) morphNow(0);
        for (const d of dots) Object.assign(d, { live: true, x: d.tx, y: d.ty, vx: 0, vy: 0 });
        draw(0, false);
        return;
      }

      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerleave", onLeave);
      const start = performance.now();
      let last = start;
      frame = requestAnimationFrame(function step(now) {
        const elapsed = now - start;
        const f = Math.min(3, (now - last) / 16.67);
        last = now;
        ctx.clearRect(0, 0, w, h);
        if (morph && !morphed && imagePoints.length && elapsed >= morph.at) morphNow(elapsed);

        for (const rocket of rockets) {
          if (rocket.burst || elapsed < rocket.at) continue;
          const p = Math.min(1, (elapsed - rocket.at) / RISE_MS);
          const y = rocket.fromY + (rocket.toY - rocket.fromY) * (1 - Math.pow(1 - p, 3));
          drawRocket(ctx, rocket.x, y, rocket.x, y + 34 * (1 - p) + 6, colors.amber);
          if (p < 1) continue;
          rocket.burst = true;
          for (const d of rocket.group) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2 + Math.random() * 4.5;
            Object.assign(d, { x: rocket.x, y: rocket.toY, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, live: true });
            d.gatherAt = elapsed + FREE_MS + Math.random() * 380;
          }
        }

        for (const d of dots) {
          if (!d.live) continue;
          if (elapsed < d.gatherAt) {
            d.vx *= 0.955;
            d.vy = d.vy * 0.955 + 0.05;
          } else {
            d.vx = (d.vx + (d.tx - d.x) * 0.022) * 0.85;
            d.vy = (d.vy + (d.ty - d.y) * 0.022) * 0.85;
          }
          const dx = d.x - pointer.x;
          const dy = d.y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 1800 && d2 > 0.01) {
            const push = ((1800 - d2) / 1800) * 1.6;
            const dist = Math.sqrt(d2);
            d.vx += (dx / dist) * push;
            d.vy += (dy / dist) * push;
          }
          d.x += d.vx * f;
          d.y += d.vy * f;
        }
        draw(now, elapsed > launchAt(text.length - 1) + RISE_MS + 1400);
        frame = requestAnimationFrame(step);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [text, count, morph?.src, morph?.at]);

  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 size-full" />;
}

const GRAVITY = 0.045;
const DRAG = 0.985;

type Spark = { x: number; y: number; vx: number; vy: number; life: number; decay: number; color: string; size: number };
type Rocket = { x: number; y: number; vx: number; vy: number; color: string };

/** Fireworks over the whole window, in the theme's colours: once the number has formed, rockets rise and burst behind the card. */
export function Fireworks() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    let width = 0;
    let height = 0;
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const { signal, light, paper, amber } = themeColors(canvas);
    const palette = [signal, signal, light, paper, amber];
    const pick = () => palette[Math.floor(Math.random() * palette.length)] ?? paper;
    let rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    const launch = () => {
      // Out to the sides, where the card does not cover them.
      const side = Math.random() < 0.5 ? 0.04 + Math.random() * 0.26 : 0.7 + Math.random() * 0.26;
      const vy = -Math.sqrt(2 * GRAVITY * height * (0.5 + Math.random() * 0.3));
      rockets.push({ x: width * side, y: height, vx: (Math.random() - 0.5) * 1.2, vy, color: pick() });
    };
    const burst = (rocket: Rocket) => {
      const count = 70 + Math.floor(Math.random() * 40);
      const speed = 3.2 + Math.random() * 2.4;
      const second = Math.random() < 0.4 ? pick() : rocket.color;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const v = speed * (0.6 + Math.random() * 0.4);
        sparks.push({
          x: rocket.x,
          y: rocket.y,
          vx: Math.cos(angle) * v,
          vy: Math.sin(angle) * v,
          life: 1,
          decay: 0.008 + Math.random() * 0.01,
          color: i % 2 ? second : rocket.color,
          size: 1.3 + Math.random() * 1.1,
        });
      }
    };

    // A volley as the number settles, then one now and then.
    const timers = [1700, 1950, 2300].map((ms) => setTimeout(launch, ms));
    let interval: ReturnType<typeof setInterval> | undefined;
    timers.push(
      setTimeout(() => {
        interval = setInterval(() => {
          launch();
          if (Math.random() < 0.3) launch();
        }, 1300);
      }, 2300),
    );

    let frame = requestAnimationFrame(function step() {
      ctx.clearRect(0, 0, width, height);

      for (const r of rockets) {
        r.x += r.vx;
        r.y += r.vy;
        r.vy += GRAVITY;
        drawRocket(ctx, r.x, r.y, r.x - r.vx * 7, r.y - r.vy * 7, amber);
        // At the top of its climb it bursts.
        if (r.vy >= -0.4) burst(r);
      }
      rockets = rockets.filter((r) => r.vy < -0.4);
      sparks = sparks.filter((s) => s.life > 0);
      for (const s of sparks) {
        s.vx *= DRAG;
        s.vy = s.vy * DRAG + GRAVITY;
        s.x += s.vx;
        s.y += s.vy;
        s.life -= s.decay;
        ctx.globalAlpha = Math.max(0, s.life);
        drawSpark(ctx, s.x, s.y, s.vx, s.vy, s.size, s.color);
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(step);
    });

    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      clearInterval(interval);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 size-full" />;
}

/** "There are over 500 of you": thanks for the first 500 users, the number drawn with one dot for each, and the Discord invite. */
export function ThanksWelcome() {
  const open = useThanks((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("There are over 500 of you. Thank you.")}
      onClick={() => close(false)}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/80 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      {reducedMotion() ? null : <Fireworks />}
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-[560px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-graphite shadow-[0_40px_160px_-30px_var(--color-signal-line),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)]"
      >
        <div className="relative isolate h-[228px] shrink-0">
          <div
            aria-hidden
            className="absolute inset-0 -z-10"
            style={{ background: "radial-gradient(ellipse 60% 75% at 50% 48%, var(--color-signal-soft), transparent 72%)" }}
          />
          <DotNumber />
          <p className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[0.6875rem] font-semibold tracking-[0.28em] text-fog uppercase motion-safe:animate-[fade-in_700ms_ease-out_2300ms_both]">
            {t("Every dot is one of you")}
          </p>
        </div>

        <div className="flex flex-col items-center gap-6 px-9 pt-3 pb-8 text-center">
          <div>
            <h2 className="font-display text-[1.875rem] leading-tight font-semibold tracking-[-0.02em] text-balance text-paper">
              {t("There are over 500 of you. Thank you.")}
            </h2>
            <p className="mx-auto mt-3 max-w-[42ch] text-[0.9rem] leading-relaxed text-pretty text-mist">
              {t(
                "SideKick started as a side project. Today more than 500 people watch Kick and Twitch with it, and every bug you reported and every idea you sent made it better. We want to build what comes next together with you, on Discord.",
              )}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" onClick={() => close(false)}>
              {t("Later")}
            </Button>
            <Button
              variant="primary"
              autoFocus
              onClick={() => close(true)}
              className="gap-2 bg-[#5865F2] px-6 text-white shadow-[inset_0_-3px_0_#3c45a5] hover:bg-[#4752c4] active:shadow-[inset_0_-1px_0_#3c45a5]"
            >
              <SocialIcon platform="discord" className="size-4" />
              {t("Join the server")}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("thanks-welcome", ThanksWelcome);
