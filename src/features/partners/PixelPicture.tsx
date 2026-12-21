import { useEffect, useRef } from "react";

const COLS = 16;
const ROWS = 9;
/** A square comes in over this many steps, like a pixel switching on. */
const ALPHAS = [0.34, 0.5, 1];
const STEP_MS = 70;

/** When a square starts: the change runs from left to right, with the squares out of line. */
const delayOf = (row: number, col: number) => col * 26 + (((row * 37 + col * 91 + row * col * 17) % 23) / 23) * 380;

/** The picture covering w × h, as CSS `object-fit: cover` would; `soft` for a small one (an avatar): blurred. */
function cover(image: HTMLImageElement | null, w: number, h: number, ground: string, soft: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, w, h);
  if (image && image.naturalWidth > 0) {
    // Blurred edges would let the ground in: a soft picture is drawn a little larger than the box.
    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight) * (soft ? 1.15 : 1);
    const [iw, ih] = [image.naturalWidth * scale, image.naturalHeight * scale];
    if (soft) ctx.filter = `blur(${Math.round(w / 30)}px) brightness(0.95) saturate(1.3)`;
    ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
  }
  return canvas;
}

/**
 * The Partners page's big picture. Another partner's (`id`) replaces the last one square by square, in the blocky style of the
 * SideKick mark; a fresh thumbnail of the same partner just replaces the old one. One canvas: nothing is left running or layered
 * once the change is done.
 */
export function PixelPicture({ src, id, soft }: { src: string | null; id: string; soft: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ id: string; image: HTMLImageElement | null; soft: boolean } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let frame = 0;
    let cancelled = false;

    const show = (image: HTMLImageElement | null) => {
      if (cancelled) return;
      const changed = shown.current?.id !== id;
      shown.current = { id, image, soft };
      const { width: w, height: h } = canvas;
      if (w === 0 || h === 0) return;
      const next = cover(image, w, h, groundOf(canvas), soft);
      if (!changed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        ctx.drawImage(next, 0, 0);
        return;
      }
      const steps = new Uint8Array(COLS * ROWS);
      const start = performance.now();
      const tick = (now: number) => {
        let waiting = false;
        for (let row = 0; row < ROWS; row++)
          for (let col = 0; col < COLS; col++) {
            const cell = row * COLS + col;
            const due = Math.min(ALPHAS.length, Math.floor((now - start - delayOf(row, col)) / STEP_MS) + 1);
            const x = Math.round((col * w) / COLS);
            const y = Math.round((row * h) / ROWS);
            const cw = Math.round(((col + 1) * w) / COLS) - x;
            const ch = Math.round(((row + 1) * h) / ROWS) - y;
            while (steps[cell]! < due) {
              ctx.globalAlpha = ALPHAS[steps[cell]!++]!;
              ctx.drawImage(next, x, y, cw, ch, x, y, cw, ch);
            }
            if (steps[cell]! < ALPHAS.length) waiting = true;
          }
        ctx.globalAlpha = 1;
        if (waiting) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    if (!src) show(null);
    else {
      const image = new Image();
      image.referrerPolicy = "no-referrer";
      image.onload = () => show(image);
      image.onerror = () => show(null);
      image.src = src;
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [src, id, soft]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const w = Math.round(canvas.clientWidth);
      const h = Math.round(canvas.clientHeight);
      if (w === canvas.width && h === canvas.height) return;
      canvas.width = w;
      canvas.height = h;
      const now = shown.current;
      if (w > 0 && h > 0) canvas.getContext("2d")?.drawImage(cover(now?.image ?? null, w, h, groundOf(canvas), now?.soft ?? false), 0, 0);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full bg-ink" />;
}

function groundOf(canvas: HTMLCanvasElement): string {
  return getComputedStyle(canvas).backgroundColor;
}
