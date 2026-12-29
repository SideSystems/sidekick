import { useEffect, useRef } from "react";
import mark from "../../../assets/logo-mark.svg";
import { cn } from "@/lib/cn";
import { shapeDots, type Point } from "./shapeDots";

/** Room around the words for the dots to fly in, in px. */
const PAD = 64;
/** Distance between the dots of a letter and their size, in px: as fine as reads well. */
const GRID = 2.3;
const DOT = 1.05;
/** The logo stands this long, then its dots leave for their letters, the nearest first. */
const LOGO_MS = 650;
const WRITE_MS = 700;
/** How far the pointer pushes, in px. */
const PUSH = 46;
/** Dots held aside by a resting pointer would tremble on and on; they freeze this long after it stopped. */
const HOLD_MS = 1200;
/** The physics run at this step whatever the display's rate. */
const STEP_MS = 1000 / 120;

type Dot = Point & { vx: number; vy: number; tx: number; ty: number; color: string; logoColor: string; leaveAt: number };

/** A stretch of a line: words, words in the logo's two colours, or the logo itself. */
export type Piece = string | { colored: string } | typeof LOGO;
export const LOGO = Symbol("logo");

/** The headings written since the app started: each comes out of the logo once, and is found written after that. */
const written = new Set<string>();

/**
 * A heading of the SIDEKICK theme written in dots: the logo comes apart and its dots gather into the words, as the thanks for the
 * first users did with their number. A logo in the text is made of dots too; it stays standing and the words fly out of it. The pointer pushes the dots
 * aside and they spring back; at rest nothing runs. `max`: the largest letters.
 */
export function DotHeading({
  id,
  lines,
  max,
  className,
}: {
  id: string;
  lines: readonly (readonly Piece[])[];
  max: string;
  className?: string;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const text = JSON.stringify(lines);
  // The logo takes about as much room as two letters.
  const letters = (piece: Piece) => (piece === LOGO ? 2 : typeof piece === "string" ? piece.length : piece.colored.length);
  const longest = Math.max(...lines.map((line) => line.reduce((sum, piece) => sum + letters(piece), 0)));

  useEffect(() => {
    const heading = headingRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!heading || !canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cancelled = false;
    let frame = 0;
    let last = 0;
    let start = 0;
    let movedAt = 0;
    let dots: Dot[] = [];
    let logo: HTMLImageElement | null = null;
    const pointer = { x: -1e4, y: -1e4 };

    const draw = (elapsed: number) => {
      ctx.clearRect(0, 0, canvas.offsetWidth, canvas.offsetHeight);
      let color = "";
      for (const dot of dots) {
        const own = elapsed < dot.leaveAt ? dot.logoColor : dot.color;
        if (own !== color) ctx.fillStyle = color = own;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, DOT, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    /** One step of the physics; whether anything still moves. */
    const move = (elapsed: number): boolean => {
      let moving = false;
      for (const dot of dots) {
        if (elapsed < dot.leaveAt) {
          moving = true;
          continue;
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
        dot.vx = (dot.vx + (dot.tx - dot.x) * 0.018) * 0.87;
        dot.vy = (dot.vy + (dot.ty - dot.y) * 0.018) * 0.87;
        dot.x += dot.vx;
        dot.y += dot.vy;
        if (Math.abs(dot.vx) + Math.abs(dot.vy) > 0.02) moving = true;
      }
      return moving;
    };

    const tick = (now: number) => {
      const elapsed = now - start;
      let moving = true;
      // After a hiccup it goes on from where it was instead of catching up.
      last = Math.max(last, now - 50);
      while (last + STEP_MS <= now && moving) {
        last += STEP_MS;
        moving = move(elapsed);
      }
      draw(elapsed);
      if (!written.has(id) && elapsed > LOGO_MS + WRITE_MS) written.add(id);
      if (elapsed > LOGO_MS + WRITE_MS + 1500 && pointer.x > 0 && now - movedAt > HOLD_MS) moving = false;
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const build = () => {
      const w = heading.offsetWidth;
      const h = heading.offsetHeight;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round((w + PAD * 2) * dpr);
      canvas.height = Math.round((h + PAD * 2) * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const style = getComputedStyle(heading);
      const standing = heading.querySelector("img");
      const words = [...heading.querySelectorAll<HTMLElement>("[data-dots]")];
      const points = shapeDots(w, h, GRID, (g) => {
        g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        g.letterSpacing = style.letterSpacing;
        for (const word of words) {
          const content = word.textContent ?? "";
          // Told apart by colour, not by place: the tails of one line hang into the next.
          g.fillStyle = word.dataset.dots === "colored" ? "#f00" : "#000";
          g.fillText(content, word.offsetLeft, word.offsetTop + g.measureText(content).fontBoundingBoxAscent);
        }
        if (standing && logo) g.drawImage(logo, standing.offsetLeft, standing.offsetTop, standing.offsetWidth, standing.offsetHeight);
      });
      const colored = words.filter((word) => word.dataset.dots === "colored");
      const paper = style.getPropertyValue("--color-paper").trim();
      const intro = !written.has(id) && !still && logo;
      const size = standing?.offsetHeight ?? h;
      const from = intro ? shapeDots(size, size, GRID * 0.62, (g) => g.drawImage(intro, 0, 0, size, size)) : [];
      const logoX = PAD + (standing?.offsetLeft ?? 0);
      const logoY = PAD + (standing?.offsetTop ?? 0);
      dots = points.map((point) => {
        // Coloured words run through the logo's two colours.
        const plain = point.color === "rgb(0 0 0)";
        const inLogo = !plain && point.color !== "rgb(255 0 0)";
        const word = plain || inLogo ? undefined : colored.findLast((c) => point.x >= c.offsetLeft - 2);
        const along = word ? (point.x - word.offsetLeft) / Math.max(1, word.offsetWidth) : 0;
        const color = inLogo ? point.color : word ? `color-mix(in oklab, #18f07f, #a873ff ${Math.round(along * 20) * 5}%)` : paper;
        const tx = point.x + PAD;
        const ty = point.y + PAD;
        const origin = from[Math.floor(Math.random() * from.length)];
        if (!origin || (standing && inLogo)) return { x: tx, y: ty, vx: 0, vy: 0, tx, ty, color, logoColor: color, leaveAt: 0 };
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 7;
        return {
          x: origin.x + logoX,
          y: origin.y + logoY,
          vx: Math.cos(angle) * speed + 3,
          vy: Math.sin(angle) * speed,
          tx,
          ty,
          color,
          logoColor: origin.color,
          leaveAt: LOGO_MS + (point.x / w) * WRITE_MS * 0.8 + Math.random() * WRITE_MS * 0.2,
        };
      });
      start = performance.now();
      draw(0);
      if (intro) wake();
    };

    const onMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const near = x > 0 && y > 0 && x < box.width && y < box.height;
      if (!near && pointer.x < 0) return;
      movedAt = performance.now();
      pointer.x = near ? x : -1e4;
      pointer.y = near ? y : -1e4;
      wake();
    };
    const observer = new ResizeObserver(build);

    const begin = () => {
      if (cancelled) return;
      observer.observe(heading);
      if (!still) window.addEventListener("pointermove", onMove, { passive: true });
    };
    if ((written.has(id) || still) && !heading.querySelector("img")) begin();
    else {
      // The face may still be loading, and the letters would take the wrong shape.
      const image = new Image();
      image.src = mark;
      void Promise.all([document.fonts.ready, image.decode().then(() => (logo = image))])
        .catch(() => undefined)
        .then(begin);
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [id, text]);

  return (
    <div className="[container-type:inline-size]">
      <h1
        ref={headingRef}
        className={cn("relative w-fit font-display leading-[1.25] font-bold tracking-[-0.03em] whitespace-pre text-transparent", className)}
        // As large as the longest line fits; a letter is about 0.6 of the size wide.
        style={{ fontSize: `min(${max}, ${(100 / (longest * 0.6)).toFixed(2)}cqw)` }}
      >
        {lines.map((line, i) => (
          <span key={i} className="block">
            {line.map((piece, j) =>
              piece === LOGO ? (
                <img
                  key={j}
                  src={mark}
                  alt=""
                  draggable={false}
                  className="mr-[0.16em] inline-block size-[0.92em] opacity-0 align-[-0.11em]"
                />
              ) : (
                <span key={j} data-dots={typeof piece === "string" ? "plain" : "colored"}>
                  {typeof piece === "string" ? piece : piece.colored}
                </span>
              ),
            )}
          </span>
        ))}
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute"
          style={{ inset: -PAD, width: `calc(100% + ${PAD * 2}px)`, height: `calc(100% + ${PAD * 2}px)` }}
        />
      </h1>
    </div>
  );
}
