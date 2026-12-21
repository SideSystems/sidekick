import { useEffect, useState } from "react";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Drives a looping demo: each `[act, ms]` is held that long, then the next, round and round. Elements pick their classes from the
 * act and CSS transitions do the motion, so retiming is editing the table. With reduced motion it stays on `final`.
 */
export function useActs<A extends string>(acts: readonly (readonly [A, number])[], running = true, final?: A): A {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!running || reducedMotion.matches) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % acts.length), acts[index]![1]);
    return () => clearTimeout(timer);
  }, [index, running, acts]);
  if (reducedMotion.matches) return final ?? acts[acts.length - 1]![0];
  return acts[index % acts.length]![0];
}
