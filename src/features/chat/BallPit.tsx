import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { playBallKnock } from "./ballSounds";

/** Knocks softer than this make no sound. */
const AUDIBLE = 1.8;

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** Index into the groups: which colour it is. */
  group: number;
}

/** Balls of one colour: how many, and whether they are greyed out (an outcome that lost). */
export interface BallGroup {
  count: number;
  color: string;
  dimmed: boolean;
}

const DIMMED = "#4d565b";
const GRAVITY = 0.32;
const MAX_BALLS = 300;
/** Frames run this long after the last change or touch, then the pile is left as it is. */
const SETTLE_MS = 3_500;
const MAX_THROW = 24;

/**
 * Balls of every group in one container, like kick.com's prediction: the mix of colours is
 * the split of the points. Balls drop in when a group grows (and drop out when it shrinks),
 * bounce a few times and settle into a pile; a dimmed group is drawn grey. A ball can be
 * picked up with the pointer, moved around and thrown.
 */
export function BallPit({ groups, className, style }: { groups: readonly BallGroup[]; className?: string; style?: CSSProperties }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const balls = useRef<Ball[]>([]);
  const key = groups.map((g) => `${Math.round(g.count)}:${g.color}:${g.dimmed ? 1 : 0}`).join("|");

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const wanted = groups.map((g) => Math.min(MAX_BALLS, Math.max(0, Math.round(g.count))));
    const started = performance.now();
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = started;
    let awakeUntil = started + SETTLE_MS;
    // The ball held by the pointer, where the pointer is, and the speed it was moved with.
    let held: { ball: Ball; id: number; x: number; y: number; vx: number; vy: number; at: number } | null = null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(() => {
      resize();
      if (frame === 0) frame = requestAnimationFrame(step);
    });
    observer.observe(canvas);
    resize();

    const spawn = (group: number): Ball => {
      const r = 3.5 + Math.random() * 2;
      return {
        group,
        r,
        x: r + Math.random() * Math.max(1, width - 2 * r),
        y: -r - Math.random() * 30,
        vx: (Math.random() - 0.5) * 2,
        vy: Math.random() * 2,
      };
    };

    const step = (now: number): void => {
      frame = 0;
      if (document.hidden) return;
      const dt = Math.min(2, (now - last) / 16.67);
      last = now;
      const list = balls.current;

      // Balls missing from a group drop in (a couple per frame); surplus ones go.
      const counts = new Array<number>(wanted.length).fill(0);
      for (const b of list) {
        if (b.group >= 0 && b.group < counts.length) counts[b.group]!++;
      }
      let settled = true;
      wanted.forEach((want, group) => {
        const have = counts[group] ?? 0;
        if (have < want) {
          list.push(spawn(group), ...(have + 1 < want ? [spawn(group)] : []));
          settled = false;
        } else if (have > want) {
          const index = list.findLastIndex((b) => b.group === group);
          if (index >= 0) list.splice(index, 1);
          settled = false;
        }
      });
      let w = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i]!.group < wanted.length) list[w++] = list[i]!;
      }
      list.length = w;

      for (const b of list) {
        if (held?.ball === b) continue;
        b.vy += GRAVITY * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.x < b.r) {
          b.x = b.r;
          if (-b.vx > AUDIBLE) playBallKnock(-b.vx, b.r);
          b.vx = Math.abs(b.vx) * 0.6;
        } else if (b.x > width - b.r) {
          b.x = width - b.r;
          if (b.vx > AUDIBLE) playBallKnock(b.vx, b.r);
          b.vx = -Math.abs(b.vx) * 0.6;
        }
        if (b.y > height - b.r) {
          b.y = height - b.r;
          if (b.vy > AUDIBLE) playBallKnock(b.vy, b.r);
          // A few bounces, each lower, then it lies still.
          b.vy = Math.abs(b.vy) > 1.1 ? -Math.abs(b.vy) * 0.55 : 0;
          b.vx *= 0.9;
        }
      }
      // Balls push each other apart and trade some speed.
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!;
          const c = list[j]!;
          const dx = c.x - a.x;
          const dy = c.y - a.y;
          const min = a.r + c.r;
          const distSq = dx * dx + dy * dy;
          if (distSq >= min * min || distSq === 0) continue;
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const push = (min - dist) / 2;
          a.x -= nx * push;
          a.y -= ny * push;
          c.x += nx * push;
          c.y += ny * push;
          const along = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (along < 0) {
            if (-along > AUDIBLE) playBallKnock(-along, Math.min(a.r, c.r));
            a.vx += nx * along * 0.75;
            a.vy += ny * along * 0.75;
            c.vx -= nx * along * 0.75;
            c.vy -= ny * along * 0.75;
          }
        }
      }

      if (held) {
        held.ball.x = held.x;
        held.ball.y = held.y;
        held.ball.vx = held.vx;
        held.ball.vy = held.vy;
        // Not moved for a moment means it was not thrown.
        if (now - held.at > 80) held.vx = held.vy = 0;
      }

      ctx.clearRect(0, 0, width, height);
      for (const b of list) {
        const group = groups[b.group];
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = group?.dimmed ? DIMMED : (group?.color ?? "#fff");
        ctx.fill();
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = group?.dimmed ? "rgb(255 255 255 / 0.18)" : "rgb(255 255 255 / 0.4)";
        ctx.fill();
      }

      // The pile needs no more frames once the balls have dropped and had time to settle
      // (until the size or the counts change).
      if (!settled || held || now < awakeUntil) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    const wake = () => {
      if (document.hidden) return;
      awakeUntil = performance.now() + SETTLE_MS;
      last = performance.now();
      if (frame === 0) frame = requestAnimationFrame(step);
    };
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else {
        wake();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const place = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onDown = (event: PointerEvent) => {
      const at = place(event);
      let best: Ball | null = null;
      let bestDist = Infinity;
      for (const b of balls.current) {
        const dist = Math.hypot(b.x - at.x, b.y - at.y);
        if (dist < b.r + 6 && dist < bestDist) {
          best = b;
          bestDist = dist;
        }
      }
      if (!best) return;
      canvas.setPointerCapture(event.pointerId);
      held = { ball: best, id: event.pointerId, x: at.x, y: at.y, vx: 0, vy: 0, at: performance.now() };
      canvas.style.cursor = "grabbing";
      wake();
    };
    const onMove = (event: PointerEvent) => {
      const at = place(event);
      if (!held) {
        let over = false;
        for (const b of balls.current) over ||= Math.hypot(b.x - at.x, b.y - at.y) < b.r + 6;
        canvas.style.cursor = over ? "grab" : "";
        return;
      }
      if (event.pointerId !== held.id) return;
      const now = performance.now();
      const elapsed = Math.max(1, now - held.at) / 16.67;
      const x = Math.min(width - held.ball.r, Math.max(held.ball.r, at.x));
      const y = Math.min(height - held.ball.r, Math.max(held.ball.r, at.y));
      const clamp = (v: number) => Math.max(-MAX_THROW, Math.min(MAX_THROW, v));
      // Smoothed, so one jittery event does not decide the throw.
      held.vx = clamp(held.vx * 0.4 + ((x - held.x) / elapsed) * 0.6);
      held.vy = clamp(held.vy * 0.4 + ((y - held.y) / elapsed) * 0.6);
      held.x = x;
      held.y = y;
      held.at = now;
    };
    const onUp = (event: PointerEvent) => {
      if (!held || event.pointerId !== held.id) return;
      if (performance.now() - held.at > 80) held.ball.vx = held.ball.vy = 0;
      else {
        held.ball.vx = held.vx;
        held.ball.vy = held.vy;
      }
      held = null;
      canvas.style.cursor = "grab";
      wake();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      document.removeEventListener("visibilitychange", onVisibility);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
    // `key` stands for the groups' contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return <canvas ref={canvasRef} aria-hidden className={cn("block touch-none", className)} style={style} />;
}
