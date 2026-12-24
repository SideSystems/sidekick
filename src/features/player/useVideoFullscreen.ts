import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { platform } from "@/lib/platform";
import { enterVideoFullscreen, exitVideoFullscreen } from "./fullscreen";

/** Fullscreen of the player whose box `container` returns. */
export function useVideoFullscreen(container: () => HTMLElement | null) {
  const [fullscreen, setFullscreen] = useState(false);
  const box = useRef(container);
  box.current = container;
  useEffect(() => {
    if (platform === "macos") {
      const win = getCurrentWindow();
      const sync = () => void win.isFullscreen().then(setFullscreen, () => undefined);
      sync();
      let disposed = false;
      let stopResize: (() => void) | undefined;
      void win
        .onResized(() => sync())
        .then((stop) => {
          if (disposed) void stop();
          else stopResize = stop;
        });
      return () => {
        disposed = true;
        stopResize?.();
      };
    }

    const onChange = () => {
      const element = box.current();
      setFullscreen(element !== null && document.fullscreenElement === element);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (platform !== "macos") return;
    const element = box.current();
    if (!element) return;
    if (fullscreen) element.setAttribute("data-native-fullscreen", "");
    else element.removeAttribute("data-native-fullscreen");
    return () => element.removeAttribute("data-native-fullscreen");
  }, [fullscreen]);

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
