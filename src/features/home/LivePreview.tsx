import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { platform } from "@/lib/platform";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { hoverPreviewHlsOptions } from "@/features/player/hoverPreviewOptions";
import { previewVideos } from "./previewVideos";

const VOLUME_FADE_MS = 400;

/**
 * A muted live preview for the home hero: the lowest rendition, small buffer.
 * Fades in over the thumbnail once frames play; torn down when unmounted.
 *
 * With `minHeight` it is a sharp preview instead: it starts on the lowest rendition at least that tall, never drops below it, and moves up
 * to `maxHeight` as soon as the connection allows.
 *
 * With `volume` above 0 it plays out loud, fading to that level; the browser may refuse sound until the page has had a key or click,
 * and then it stays muted.
 */
export function LivePreview({
  slug,
  minHeight,
  maxHeight,
  volume: wanted = 0,
}: {
  slug: string;
  minHeight?: number;
  maxHeight?: number;
  /** 0 keeps it muted; above 0 it plays with sound at this level (0–1) once the browser allows it. */
  volume?: number;
}) {
  const url = useWebChannel(slug).data?.playbackUrl ?? null;
  const volume = usePlaybackStats((s) => s.silenced) ? 0 : wanted;
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);

  // First of the effects, so the others find the element. The last one gives it back.
  useEffect(() => {
    const video = previewVideos.take();
    const onPlaying = () => setPlaying(true);
    video.addEventListener("playing", onPlaying);
    boxRef.current?.append(video);
    videoRef.current = video;
    return () => video.removeEventListener("playing", onPlaying);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;
    setPlaying(false);
    let cancelled = false;
    let hls: import("hls.js").default | null = null;
    void Promise.all([import("hls.js"), import("@/features/player/manifestLoader")]).then(
      ([{ default: Hls, Events }, { MasterViaIpcLoader }]) => {
        if (cancelled) return;
        const sharp = minHeight !== undefined;
        const instance = new Hls({
          pLoader: MasterViaIpcLoader,
          enableWorker: true,
          maxBufferLength: sharp ? 10 : 6,
          capLevelToPlayerSize: !sharp,
          lowLatencyMode: false,
          ...hoverPreviewHlsOptions(),
          // Sharp: loading waits until the renditions are known, so it can start on the right one.
          ...(sharp ? { autoStartLoad: false } : { startLevel: 0 }),
        });
        hls = instance;
        instance.on(Events.MANIFEST_PARSED, (_event, data) => {
          if (sharp) {
            const first = data.levels.findIndex((level) => level.height >= minHeight);
            if (first >= 0) {
              instance.startLevel = first;
              instance.config.minAutoBitrate = data.levels[first]!.bitrate;
            }
            if (maxHeight !== undefined) {
              const top = data.levels.reduce((best, level, i) => (level.height <= maxHeight ? i : best), -1);
              if (top >= 0) instance.autoLevelCapping = top;
            }
            instance.startLoad(-1);
          }
          // Sound refused (no key or click yet): carry on muted rather than not at all.
          void video.play().catch(() => {
            // Refused because this preview is gone: the element may already play the next one.
            if (cancelled) return;
            video.muted = true;
            void video.play().catch(() => undefined);
          });
        });
        instance.loadSource(url);
        instance.attachMedia(video);
      },
    );
    return () => {
      cancelled = true;
      video.pause();
      hls?.destroy();
      video.removeAttribute("src");
      if (platform !== "linux") video.load();
    };
  }, [url, minHeight, maxHeight]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let frame = 0;
    if (volume <= 0) {
      video.muted = true;
      return;
    }
    // The level as heard: a slider at half sounds about half as loud (the element's volume is a plain amplitude).
    const target = Math.min(1, volume * volume);
    const wasMuted = video.muted;
    video.muted = false;
    // Muted while it started (sound was refused then): it may have stopped; go on, now with sound.
    if (video.paused) void video.play().catch(() => undefined);
    // Coming out of silence it fades in; a change of level while it is heard applies at once, so a slider follows the hand.
    if (!wasMuted) {
      video.volume = target;
      return;
    }
    video.volume = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / VOLUME_FADE_MS);
      video.volume = target * t;
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [volume, url]);

  // Last of the effects, as cleanups run in order: hls.js only empties an element that still has its source.
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      videoRef.current = null;
      if (video) previewVideos.release(video);
    };
  }, []);

  return (
    <div
      ref={boxRef}
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 size-full transition-opacity duration-500",
        playing ? "opacity-100" : "opacity-0",
      )}
    />
  );
}
