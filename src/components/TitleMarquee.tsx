import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Scroll speed of a long title, in px per second. */
const SCROLL_SPEED = 28;
/** The same for a title that scrolls on its own (a tooltip is read, not hovered: quicker), and how long it rests at each end. */
const AUTO_SPEED = 45;
const AUTO_REST_MS = 1000;
/** Width of the fade at the end, in px (keep in step with the mask below): the scroll goes this far past the end so the last letters clear it. */
const FADE = 14;

/**
 * Text on one line. When it doesn't fit, its end fades out, and while the pointer is over it (or over the enclosing `group/chip`, such as
 * a chip or pill) it glides to its end, easing in and out; moving away brings it back. With reduced motion it only fades.
 * `auto` is for text the pointer cannot be over (a tooltip): it glides to its end and back on its own, again and again.
 */
export function TitleMarquee({ children, auto = false }: { children: ReactNode; auto?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = text.current;
    if (!outer || !inner) return;
    const measure = () => setOverflow(Math.max(0, Math.ceil(inner.scrollWidth - outer.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  const shift = overflow + FADE;
  // On its own: rests, glides to the end, rests, glides back, forever. Timed in code because the rests must stay as long
  // however far it goes, which keyframe percentages cannot do.
  useEffect(() => {
    const inner = text.current;
    if (!auto || overflow <= 0 || !inner || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const travel = Math.max(1200, (shift / AUTO_SPEED) * 1000);
    const cycle = AUTO_REST_MS * 2 + travel * 2;
    const at = (ms: number) => ms / cycle;
    const animation = inner.animate(
      [
        { transform: "translateX(0)", offset: 0 },
        { transform: "translateX(0)", offset: at(AUTO_REST_MS), easing: "ease-in-out" },
        { transform: `translateX(-${shift}px)`, offset: at(AUTO_REST_MS + travel) },
        { transform: `translateX(-${shift}px)`, offset: at(AUTO_REST_MS * 2 + travel), easing: "ease-in-out" },
        { transform: "translateX(0)", offset: 1 },
      ],
      { duration: cycle, iterations: Infinity },
    );
    return () => animation.cancel();
  }, [auto, overflow, shift]);
  return (
    <span
      ref={box}
      className={cn(
        "group/marquee block min-w-0 overflow-hidden",
        overflow > 0 && "[mask-image:linear-gradient(to_right,#000_calc(100%-14px),transparent)]",
      )}
    >
      <span
        ref={text}
        style={
          overflow > 0 ? ({ "--shift": `-${shift}px`, "--dur": `${Math.max(1.5, shift / SCROLL_SPEED)}s` } as CSSProperties) : undefined
        }
        className={cn(
          "inline-block whitespace-nowrap",
          overflow > 0 &&
            !auto &&
            "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out " +
              "motion-safe:group-hover/marquee:[transform:translateX(var(--shift))] motion-safe:group-hover/marquee:[transition-duration:var(--dur)] motion-safe:group-hover/marquee:ease-in-out " +
              "motion-safe:group-hover/chip:[transform:translateX(var(--shift))] motion-safe:group-hover/chip:[transition-duration:var(--dur)] motion-safe:group-hover/chip:ease-in-out",
        )}
      >
        {children}
      </span>
    </span>
  );
}
