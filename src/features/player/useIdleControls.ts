import { useEffect, useRef, useState } from "react";

const CONTROLS_IDLE_MS = 2_500;

/** A player's controls: shown while the pointer (or a key) is at work, gone a moment after. */
export function useIdleControls(initiallyVisible: boolean) {
  const [controlsVisible, setControlsVisible] = useState(initiallyVisible);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const revealControls = () => {
    setControlsVisible(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setControlsVisible(false), CONTROLS_IDLE_MS);
  };
  const hideControls = () => setControlsVisible(false);
  return { controlsVisible, revealControls, hideControls };
}
