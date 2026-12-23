import { useEffect, useRef, type RefObject } from "react";
import { shapeDots, type Point } from "@/features/home/shapeDots";
import { useSettings } from "@/features/settings/settings";
import { dotPainter, type Rgb } from "./dotPainter";
import { playIntroSound, type Tap } from "./introSound";
import mark from "../../../assets/logo-mark.svg";

/**
 * The intro in ms: the window as it looked falls apart into dots of its own colours, from the middle outwards. They stream together
 * into the logo, which then lets them go into the small logo and the name.
 */
const CRUMBLE_FROM = 350;
const CRUMBLE_MS = 1500;
const LEAVE_MS = 3150;
const WRITE_MS = 550;
/** When the text under the name may come. */
const READY_MS = LEAVE_MS + WRITE_MS + 450;
/** The old window comes apart into cells this large, in px. */
const CELL = 10;
/** Distance between the dots at the end and their size, in px. */
const GRID = 2.7;
const DOT = 1.2;
/** How far the pointer pushes, in px, and how long dots held aside by a resting one keep trembling. */
const PUSH = 60;
const HOLD_MS = 1200;
/** Once it rests, something unseen runs through the name once, as the pointer would: it shows that the dots give way. */
const HINT_FROM = READY_MS + 650;
const HINT_MS = 1300;
/** The physics run at this step whatever the display's rate. */
const STEP_MS = 1000 / 120;
const WORD = "SIDEKICK";

/** A piece of the old window on its way into the logo; there are more of these than the logo needs, and the rest melt into it. */
type Piece = Point & { color: Rgb; leaveAt: number; takes: number; bend: number; to: Dot };

type Dot = Point & {
  vx: number;
  vy: number;
  r: number;
  /** It has arrived in the logo. */
  here: boolean;
  leaveAt: number;
  left: boolean;
  big: Point;
  end: Point;
  /** Its colour in the logo and in the name. */
  color: Rgb;
  endColor: Rgb;
};

const rgb = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3).map((part) => Number(part) / 255) as unknown as Rgb;
const mix = (a: Rgb, b: Rgb, p: number): Rgb => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p];

/** Drawn over the whole window; the dots end up in `stageRef`'s box. Once they rest nothing runs; the pointer pushes them aside. */
export function ThemeIntro({
  picture,
  stageRef,
  skipped,
  onReady,
}: {
  /** The window as it looked before; without it the dots come out of the dark. */
  picture: ImageBitmap | null;
  stageRef: RefObject<HTMLDivElement | null>;
  skipped: boolean;
  onReady: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skippedRef = useRef(skipped);
  useEffect(() => {
    skippedRef.current = skipped;
  }, [skipped]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const painter = canvas && dotPainter(canvas);
    // Without it there is still the text.
    if (!painter) return onReady();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cancelled = false;
    let frame = 0;
    let last = 0;
    let time = 0;
    let movedAt = 0;
    let ready = false;
    let hush = () => {};
    /** The hint has been given, or is not needed as the pointer got there first. */
    let hinted = false;
    let logo: HTMLImageElement | null = null;
    let dots: Dot[] = [];
    let pieces: Piece[] = [];
    let bigDot = DOT;
    let reach = 0;
    const pointer = { x: -1e4, y: -1e4 };

    const finish = () => {
      if (ready) return;
      ready = true;
      onReady();
    };

    const draw = () => {
      const crumbled = Math.max(0, time - CRUMBLE_FROM) / CRUMBLE_MS;
      if (time < LEAVE_MS) {
        for (const { x, y, color, leaveAt, takes, bend, to } of pieces) {
          const p = (time - leaveAt) / takes;
          if (p < 0) continue;
          if (p >= 1) {
            to.here = true;
            continue;
          }
          // Lets go slowly, then is drawn in ever faster; each on its own slight bend.
          const e = p * p * (1.6 - 0.6 * p);
          const aside = Math.sin(p * Math.PI) * bend;
          const dx = to.big.x - x;
          const dy = to.big.y - y;
          const length = Math.hypot(dx, dy) || 1;
          const r = CELL * 0.52 + (bigDot - CELL * 0.52) * Math.min(1, p * 1.6);
          // The old look's darks would be lost on the dark ground, so a piece lights up on its way.
          painter.dot(
            x + dx * e - (dy / length) * aside,
            y + dy * e + (dx / length) * aside,
            r,
            mix(color, to.color, Math.min(1, p * 1.25)),
            1,
          );
        }
      }
      for (const dot of dots) if (dot.here) painter.dot(dot.x, dot.y, dot.r, dot.left ? dot.endColor : dot.color, 1);
      painter.show(crumbled < 1.2 ? (time < CRUMBLE_FROM ? -1e3 : holeAt(crumbled)) : null);
    };

    /** How large the hole in the old window is; it opens faster and faster. */
    const holeAt = (p: number) => -70 + (reach + 140) * p ** 1.5;
    const whenHole = (radius: number) => CRUMBLE_FROM + CRUMBLE_MS * Math.max(0, (radius + 70) / (reach + 140)) ** (1 / 1.5);

    /** One step of the physics once the logo lets go; whether anything still moves. */
    const move = (): boolean => {
      if (time < LEAVE_MS) return true;
      let moving = time < LEAVE_MS + WRITE_MS + 300;
      for (const dot of dots) {
        dot.here = true;
        if (time < dot.leaveAt) continue;
        if (!dot.left) {
          dot.left = true;
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 8;
          dot.vx = Math.cos(angle) * speed;
          dot.vy = Math.sin(angle) * speed;
        }
        const dx = dot.x - pointer.x;
        const dy = dot.y - pointer.y;
        const squared = dx * dx + dy * dy;
        if (squared < PUSH * PUSH && squared > 0.01) {
          const distance = Math.sqrt(squared);
          const push = (1 - distance / PUSH) * 1.5;
          dot.vx += (dx / distance) * push;
          dot.vy += (dy / distance) * push;
        }
        dot.vx = (dot.vx + (dot.end.x - dot.x) * 0.018) * 0.87;
        dot.vy = (dot.vy + (dot.end.y - dot.y) * 0.018) * 0.87;
        dot.x += dot.vx;
        dot.y += dot.vy;
        dot.r += (DOT - dot.r) * 0.05;
        if (Math.abs(dot.vx) + Math.abs(dot.vy) > 0.02) moving = true;
      }
      return moving;
    };

    /** Everything in its last place at once. */
    const settle = () => {
      time = READY_MS;
      for (const dot of dots) Object.assign(dot, dot.end, { vx: 0, vy: 0, r: DOT, here: true, left: true });
      draw();
      finish();
    };

    const tick = (now: number) => {
      if (skippedRef.current && !ready) {
        hush();
        settle();
      }
      let moving = true;
      if (!hinted && time > HINT_FROM) {
        const p = (time - HINT_FROM) / HINT_MS;
        const box = stageRef.current?.getBoundingClientRect();
        hinted = p >= 1 || !box;
        movedAt = now;
        pointer.x = hinted || !box ? -1e4 : box.left - PUSH + (box.width + 2 * PUSH) * p * p * (3 - 2 * p);
        // The name fills the lower half of the box.
        pointer.y = box ? box.top + box.height * 0.75 : -1e4;
      }
      // After a hiccup it goes on from where it was instead of catching up.
      last = Math.max(last, now - 50);
      while (last + STEP_MS <= now && moving) {
        last += STEP_MS;
        time += STEP_MS;
        moving = move() || !hinted;
      }
      draw();
      if (time > READY_MS) finish();
      if (time > READY_MS + 1500 && pointer.x > 0 && now - movedAt > HOLD_MS) moving = false;
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const build = () => {
      const stage = stageRef.current;
      if (!stage || !logo) return;
      const image = logo;
      const w = window.innerWidth;
      const h = window.innerHeight;
      painter.resize(w, h);
      reach = Math.hypot(w, h) / 2;

      const box = stage.getBoundingClientRect();
      const small = box.height * 0.5;
      const size = Math.min(box.height * 0.36, box.width / 5.6);
      const ends = [
        ...shapeDots(small, small, GRID, (g) => g.drawImage(image, 0, 0, small, small)).map((dot) => ({
          ...dot,
          x: dot.x + box.left + (box.width - small) / 2,
          y: dot.y + box.top,
        })),
        ...shapeDots(box.width, box.height - small, GRID, (g) => {
          g.font = `700 ${size}px Onest, system-ui, sans-serif`;
          g.letterSpacing = `${size * -0.02}px`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillStyle = "#f5f5f7";
          g.fillText(WORD, box.width / 2, (box.height - small) / 2 + size * 0.08);
        }).map((dot) => ({ ...dot, x: dot.x + box.left, y: dot.y + box.top + small })),
      ];

      // The large logo takes as many dots as the end has, so none is left over.
      const large = Math.min(w, h) * 0.5;
      const paint = (g: CanvasRenderingContext2D) => g.drawImage(image, 0, 0, large, large);
      const grid = 4 * Math.sqrt(shapeDots(large, large, 4, paint).length / Math.max(1, ends.length));
      const bigs = shapeDots(large, large, grid, paint);
      if (!bigs.length) return;
      bigDot = grid * 0.46;
      // Shuffled, so neighbours in the logo part ways when it lets go.
      const order = bigs.map((big) => ({ big, key: Math.random() })).sort((a, b) => a.key - b.key);
      dots = ends.map((end, i) => {
        const { big } = order[i % order.length]!;
        const place = { x: (w - large) / 2 + big.x, y: (h - large) / 2 + big.y };
        const along = (end.x - box.left) / box.width;
        return {
          ...place,
          vx: 0,
          vy: 0,
          r: bigDot,
          here: false,
          leaveAt: LEAVE_MS + along * WRITE_MS * 0.8 + Math.random() * WRITE_MS * 0.2,
          left: false,
          big: place,
          end: { x: end.x, y: end.y },
          color: rgb(big.color),
          endColor: rgb(end.color),
        };
      });

      const columns = Math.ceil(w / CELL);
      const rows = Math.ceil(h / CELL);
      let colors: Uint8ClampedArray | null = null;
      if (picture) {
        painter.setPicture(picture, CELL);
        const canvas = document.createElement("canvas");
        canvas.width = columns;
        canvas.height = rows;
        const g = canvas.getContext("2d", { willReadFrequently: true });
        // One pixel for each cell: its average colour.
        g?.drawImage(picture, 0, 0, columns, rows);
        colors = g?.getImageData(0, 0, columns, rows).data ?? null;
      }
      const cells = Array.from({ length: columns * rows }, (_, i) => ({ i, key: Math.random() })).sort((a, b) => a.key - b.key);
      // Every dot of the logo gets a piece, however small the window is.
      pieces = Array.from({ length: Math.max(cells.length, dots.length) }, (_, n) => {
        const { i } = cells[n % cells.length]!;
        const x = ((i % columns) + 0.5) * CELL;
        const y = (Math.floor(i / columns) + 0.5) * CELL;
        const at = i * 4;
        const away = Math.hypot(x - w / 2, y - h / 2);
        return {
          x,
          y,
          color: colors ? ([colors[at]! / 255, colors[at + 1]! / 255, colors[at + 2]! / 255] as const) : ([0.04, 0.04, 0.04] as const),
          leaveAt: whenHole(away + (Math.random() - 0.5) * 120),
          takes: 620 + Math.random() * 480,
          bend: (Math.random() - 0.5) * 160,
          to: dots[n % dots.length]!,
        };
      });
    };

    /** What is heard of the dots: a few of each kind, exactly when they are seen to let go and land. */
    const taps = (): Tap[] => {
      const pan = (x: number) => (x / window.innerWidth) * 2 - 1;
      const some = <T,>(items: T[], count: number) => items.filter((_, i) => i % Math.ceil(items.length / count) === 0);
      return [
        ...some(pieces, 450).map((piece): Tap => ({ at: piece.leaveAt, pan: pan(piece.x), kind: "loose" })),
        ...some(pieces, 700).map((piece): Tap => ({ at: piece.leaveAt + piece.takes, pan: pan(piece.x) * 0.4, kind: "logo" })),
        // By its place in the name, the whole width of it.
        ...some(dots, 220).map((dot): Tap => {
          const box = stageRef.current?.getBoundingClientRect();
          return { at: dot.leaveAt + 330, pan: box ? ((dot.end.x - box.left) / box.width) * 2 - 1 : 0, kind: "word" };
        }),
      ];
    };

    const onResize = () => {
      hinted = true;
      hush();
      build();
      settle();
    };
    const onMove = (event: PointerEvent) => {
      movedAt = performance.now();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      const box = stageRef.current?.getBoundingClientRect();
      if (ready && box && pointer.y > box.top - PUSH && pointer.y < box.bottom + PUSH) {
        hinted = true;
        wake();
      }
    };

    const image = new Image();
    image.src = mark;
    // The face may still be loading, and the letters would take the wrong shape.
    void Promise.all([document.fonts.load("700 96px Onest", WORD).catch(() => undefined), image.decode()])
      .then(() => {
        if (cancelled) return;
        logo = image;
        build();
        window.addEventListener("resize", onResize);
        if (still) return settle();
        window.addEventListener("pointermove", onMove, { passive: true });
        // As loud as the player is set, and silent when it is muted.
        const { volume, muted } = useSettings.getState();
        if (!muted) hush = playIntroSound(taps(), LEAVE_MS + WRITE_MS + 330, volume);
        wake();
      })
      // Without the picture there is still the text.
      .catch(finish);
    return () => {
      cancelled = true;
      hush();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
    };
  }, [picture, stageRef, onReady]);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-screen w-screen" />;
}
