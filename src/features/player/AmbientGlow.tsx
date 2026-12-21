import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { platform, type Platform } from "@/lib/platform";
import { useSettings } from "@/features/settings/settings";
import { usePlaybackStats } from "./playbackStats";

/** Colour sampling resolution: one draw of the frame, scaled way down. */
const SAMPLE_WIDTH = 16;
const SAMPLE_HEIGHT = 9;
/**
 * Output canvas: the video's area (48×27) plus a transparent margin for the
 * blur to fade into. The margin must exceed ~3× the blur radius, or the glow
 * ends in a hard edge. Square pixels: the canvas keeps the video's scale.
 */
const INNER_WIDTH = 48;
const INNER_HEIGHT = 27;
const MARGIN = 8;
const GLOW_WIDTH = INNER_WIDTH + 2 * MARGIN;
const GLOW_HEIGHT = INNER_HEIGHT + 2 * MARGIN;
const GLOW_FILTER = "blur(2.5px) saturate(1.6)";
/** Positions the canvas so its inner area covers the video exactly. */
const GLOW_STYLE = {
  left: `${(-100 * MARGIN) / INNER_WIDTH}%`,
  top: `${(-100 * MARGIN) / INNER_HEIGHT}%`,
  width: `${(100 * GLOW_WIDTH) / INNER_WIDTH}%`,
  height: `${(100 * GLOW_HEIGHT) / INNER_HEIGHT}%`,
};
/**
 * Whether live video-to-canvas sampling for ambient glow is safe on this platform.
 * On Linux (WebKitGTK / GstGL), calling `canvas.drawImage(video)` on a hardware-composited GStreamer video triggers a
 * `SIGFPE` (`trap divide error`) in `gstglcontext` inside `libnvidia-eglcore.so`, crashing `WebKitWebProcess` (the same
 * `libgstgl` bug that already skips `shouldHoldLastFrame` in `hlsEngine.ts`).
 */
export function ambientSupported(p: Platform = platform): boolean {
  return p !== "linux";
}

/**
 * Sampling cadence and blend factor. On Linux (WebKitGTK/GStreamer) each `drawImage(video)` reads a decoded frame back
 * from the GPU; sampling at ~2 Hz instead of ~8 Hz cuts those readbacks by ~76% while keeping the glow smooth. When
 * unfocused on Linux (Wayland rarely marks covered windows hidden), drop further to 0.5 Hz so background games keep GPU.
 */
export function ambientSampling(p: Platform = platform, focused = true): { intervalMs: number; blendAlpha: number } {
  if (p !== "linux") return { intervalMs: 120, blendAlpha: 0.18 };
  return focused ? { intervalMs: 500, blendAlpha: 0.35 } : { intervalMs: 2000, blendAlpha: 0.5 };
}

/**
 * Ambient glow behind the video (like YouTube's ambient mode). The blur is
 * baked into a tiny canvas when a sample is taken, and the browser only scales
 * it up. A CSS `filter: blur()` here would be recomputed on every video frame
 * and costs the compositor enough to make 1080p60 drop frames and stall.
 */
export function AmbientGlow({ className }: { className?: string }) {
  const supported = ambientSupported();
  const enabled = useSettings((s) => s.ambient) && supported;
  const video = usePlaybackStats((s) => s.video);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!enabled || !video) return;
    const canvas = canvasRef.current;
    const glow = canvas?.getContext("2d");
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = SAMPLE_WIDTH;
    sampleCanvas.height = SAMPLE_HEIGHT;
    const sample = sampleCanvas.getContext("2d", { alpha: false });
    if (!canvas || !glow || !sample) return;

    sample.fillStyle = "#0a0c0b";
    sample.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    glow.filter = GLOW_FILTER;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const { intervalMs } = ambientSampling(platform, document.hasFocus());
      timer = setTimeout(tick, intervalMs);
    };
    const tick = () => {
      if (!document.hidden && !video.paused && video.readyState >= 2) {
        const { blendAlpha } = ambientSampling(platform, document.hasFocus());
        sample.globalAlpha = blendAlpha;
        try {
          sample.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          glow.clearRect(0, 0, GLOW_WIDTH, GLOW_HEIGHT);
          glow.drawImage(sampleCanvas, MARGIN, MARGIN, INNER_WIDTH, INNER_HEIGHT);
        } catch {
          // A tainted or not-yet-decodable frame: skip this sample.
        }
      }
      schedule();
    };
    const onFocusChange = () => {
      clearTimeout(timer);
      schedule();
    };
    schedule();
    window.addEventListener("focus", onFocusChange);
    window.addEventListener("blur", onFocusChange);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", onFocusChange);
      window.removeEventListener("blur", onFocusChange);
    };
  }, [enabled, video]);

  if (!supported) return null;

  return (
    <canvas
      ref={canvasRef}
      width={GLOW_WIDTH}
      height={GLOW_HEIGHT}
      aria-hidden
      style={GLOW_STYLE}
      className={cn(
        "pointer-events-none absolute transition-opacity duration-700",
        enabled && video ? "opacity-70" : "opacity-0",
        className,
      )}
    />
  );
}
