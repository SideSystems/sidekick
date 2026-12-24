import { useEffect, useRef, useState } from "react";
import { enterVideoFullscreen, exitVideoFullscreen } from "./fullscreen";

/** Fullscreen of the player whose box `container` returns. */
export function useVideoFullscreen(container: () => HTMLElement | null) {
  const [fullscreen, setFullscreen] = useState(false);
  const box = useRef(container);
  box.current = container;
  useEffect(() => {
    const onChange = () => {
      const element = box.current();
      setFullscreen(element !== null && document.fullscreenElement === element);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Leaving fullscreen with Esc ends the element's fullscreen only; take the window out of it too.
  const wasFullscreen = useRef(false);
  useEffect(() => {
    if (wasFullscreen.current && !fullscreen) void exitVideoFullscreen();
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);

  const toggleFullscreen = () => {
    const element = container();
    if (element) void (fullscreen ? exitVideoFullscreen() : enterVideoFullscreen(element));
  };
  return { fullscreen, toggleFullscreen };
}
