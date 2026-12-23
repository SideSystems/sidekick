import { useEffect, useRef, useState } from "react";
import Hls, { Events } from "hls.js";
import { cn } from "@/lib/cn";
import { platform } from "@/lib/platform";
import { useSettings } from "@/features/settings/settings";
import { duckLiveAudio, usePlaybackStats } from "./playbackStats";
import { hoverPreviewDelayMs, hoverPreviewHlsOptions } from "./hoverPreviewOptions";

export { hoverPreviewDelayMs, hoverPreviewHlsOptions };

/**
 * Looping preview of a clip inside its card, with sound at the player's
 * volume, shown while hovered (like kick.com). Mounted only during the hover,
 * so at most one plays; it fades in over the thumbnail once frames are on
 * screen and is torn down on leave. A live stream on the same page is muted
 * meanwhile, so the two don't talk over each other. With `clipPreviewSound`
 * off the preview stays silent and the live stream keeps its sound.
 */
export function HoverPreview({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const volume = useSettings((s) => s.volume);
  const muted = useSettings((s) => s.muted);
  const sound = useSettings((s) => s.clipPreviewSound);
  const silenced = usePlaybackStats((s) => s.silenced);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted || !sound || silenced;
  }, [volume, muted, sound, silenced]);

  useEffect(() => (sound ? duckLiveAudio() : undefined), [sound]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Small buffer and the smallest rendition that fills the card.
    const hls = new Hls({
      enableWorker: true,
      maxBufferLength: 8,
      capLevelToPlayerSize: true,
      startLevel: 0,
      ...hoverPreviewHlsOptions(),
    });
    hls.on(Events.MANIFEST_PARSED, () => void video.play().catch(() => undefined));
    hls.loadSource(src);
    hls.attachMedia(video);
    return () => {
      video.pause();
      hls.destroy();
      video.removeAttribute("src");
      // On Linux (WebKitGTK/GstGL), `hls.destroy()` already detaches MediaSource; a synchronous `load()` during
      // unmount forces an extra GStreamer state transition on the dying element.
      if (platform !== "linux") video.load();
    };
  }, [src]);

  return (
    <video
      ref={videoRef}
      muted={!sound}
      loop
      playsInline
      aria-hidden
      onPlaying={() => setPlaying(true)}
      className={cn(
        "pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-200",
        playing ? "opacity-100" : "opacity-0",
      )}
    />
  );
}
