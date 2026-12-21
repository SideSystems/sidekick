import { useEffect, useRef, useState, type RefObject } from "react";
import confetti from "canvas-confetti";
import { useSettings } from "@/features/settings/settings";

/** An event older than this when its row mounts (history, a reopened chat) is shown still: only a fresh one celebrates. */
export const FRESH_MS = 5_000;
/** The card lands first; the count and the confetti start a moment later. */
export const COUNT_DELAY_MS = 260;
const COUNT_MS = 1_100;

/** How far inside the chat's edge confetti starts from when its event has scrolled out of view. */
const CHAT_EDGE_PX = 48;

export const GREEN = ["#53fc18", "#74ff42", "#3fbf12", "#eef1ef", "#b4bab6"];

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether an event just happened and motion is welcome. Decided once, when the row mounts. */
export function useFresh(createdAt: number): boolean {
  return useState(() => Date.now() - createdAt < FRESH_MS && !reducedMotion())[0];
}

/** The count rises to its value, fast first and slowing down; with `animate` off it is the value at once. */
export function useCountUp(target: number, animate: boolean): number {
  const [value, setValue] = useState(animate ? 0 : target);
  useEffect(() => {
    if (!animate) return;
    const start = performance.now() + COUNT_DELAY_MS;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      setValue(Math.round(target * (t === 1 ? 1 : 1 - 2 ** (-10 * t))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, animate]);
  return animate ? value : target;
}

export interface Burst {
  /** About 1 is a raid-sized burst; 0 throws nothing. */
  power: number;
  colors?: string[];
  /** `star` for subs; the default mixes squares and circles. */
  shapes?: Array<"square" | "circle" | "star">;
  /** Degrees; 90 is straight up, larger leans left. */
  angle?: number;
}

/** Confetti over the whole window, thrown from `origin`: two overlapping bursts, so it fans out and then keeps coming. */
export function celebrate(origin: HTMLElement, { power, colors = GREEN, shapes, angle = 120 }: Burst): void {
  if (power <= 0 || !useSettings.getState().eventConfetti) return;
  const rect = origin.getBoundingClientRect();
  // A big gift lists everyone under its ticket and the chat scrolls on, so the ticket can already be out of sight: the
  // confetti then comes from the edge of chat, nearest to it, instead of from nowhere.
  const log = origin.closest('[role="log"]')?.getBoundingClientRect();
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));
  const centerY = rect.top + rect.height / 2;
  const y = log ? clamp(centerY, log.top + CHAT_EDGE_PX, log.bottom - CHAT_EDGE_PX) : centerY;
  const point = { x: (rect.left + rect.width / 2) / window.innerWidth, y: y / window.innerHeight };
  const shared = {
    origin: point,
    colors,
    ...(shapes && { shapes }),
    zIndex: 150,
    useWorker: false,
    disableForReducedMotion: true,
  } as const;
  const scale = Math.min(1, 0.7 + power * 0.3);
  confetti({
    ...shared,
    particleCount: Math.round(80 * power),
    angle,
    spread: 75,
    startVelocity: 52 * Math.min(1, 0.55 + power * 0.45),
    gravity: 1.1,
    decay: 0.92,
    ticks: 240,
    scalar: scale,
  });
  setTimeout(
    () =>
      confetti({
        ...shared,
        particleCount: Math.round(55 * power),
        angle: 90,
        spread: 110,
        startVelocity: 38 * Math.min(1, 0.55 + power * 0.45),
        gravity: 0.95,
        decay: 0.93,
        ticks: 260,
        scalar: scale * 0.85,
      }),
    140,
  );
}

/** Throws the burst from `ref` once, shortly after the card has landed. */
export function useCelebrate(ref: RefObject<HTMLElement | null>, fresh: boolean, burst: Burst): void {
  const latest = useRef(burst);
  latest.current = burst;
  useEffect(() => {
    if (!fresh || latest.current.power <= 0) return;
    const timer = setTimeout(() => ref.current && celebrate(ref.current, latest.current), COUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [fresh, ref]);
}
