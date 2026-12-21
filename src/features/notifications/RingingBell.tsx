import { useEffect, useRef, useState } from "react";
import { BellRing } from "@/components/animate-ui/icons/bell-ring";

/** One shake of the bell lasts about a second (the longest part of the icon's animation is 1.1 s). */
const SHAKE_MS = 1150;
const REST_MS = 200;

/**
 * The bell shaking twice, then `onDone`. The animation is started a frame after the icon is on screen, not as it mounts: the icon's
 * own start-up (run twice by React's development mode) otherwise cancels itself and nothing moves.
 */
export function RingingBell({ onDone }: { onDone(): void }) {
  const [shaking, setShaking] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShaking(true));
    const timers = [
      setTimeout(() => setShaking(false), SHAKE_MS),
      setTimeout(() => setShaking(true), SHAKE_MS + REST_MS),
      setTimeout(() => done.current(), 2 * SHAKE_MS + REST_MS),
    ];
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, []);

  return <BellRing animate={shaking} className="size-[17px] text-signal" />;
}
