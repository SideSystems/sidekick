import type { HlsConfig } from "hls.js";
import { platform, type Platform } from "@/lib/platform";

/**
 * Hover debounce before mounting a clip's HLS preview. Linux waits slightly longer so quick pointer sweeps across clip
 * cards do not spin up and tear down GStreamer GL pipelines unnecessarily.
 */
export function hoverPreviewDelayMs(p: Platform = platform): number {
  return p === "linux" ? 500 : 300;
}

/** Extra hls.js options for preview players: keep progressive partial appends off on Linux (WebKitGTK/GStreamer MSE). */
export function hoverPreviewHlsOptions(p: Platform = platform): Partial<HlsConfig> {
  return p === "linux" ? { progressive: false } : {};
}
