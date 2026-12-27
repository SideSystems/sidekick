import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { formatDuration } from "@/lib/format";
import { isPlainFile, vodLoaderConfig } from "./vodSource";
import { storyboardTile, type Storyboard } from "@/kick/unofficial/channelMedia";

const WIDTH = 288;
/** Resting this long on one spot swaps the quick, rough picture for a sharper one. */
const SHARPEN_MS = 280;
/** The height the sharper picture aims for. */
const SHARP_HEIGHT = 360;
/** A seek that never reports back is given up on after this long, so the next one can go. */
const SEEK_GIVE_UP_MS = 1_500;

/**
 * A small picture of the recording at `time` (seconds), floating over the timeline at `x` px from its left edge, the way YouTube
 * shows it. A second, silent copy of the recording is moved to the spot: at its lowest quality first, so the picture follows a sweep at
 * once, and at a sharper one when the pointer rests. The copy is made as soon as the bar is there (`warm`), so the first sweep does not wait
 * for a manifest, and it moves the moment the last move has landed instead of after a delay. `trackWidth` keeps the picture inside the bar.
 * With Kick's `storyboard`, its tile shows at once and the copy only moves when the pointer rests, for the sharper picture.
 */
export function TimelinePreview({
  src,
  time,
  x,
  trackWidth,
  active,
  label,
  storyboard = null,
}: {
  storyboard?: Storyboard | null;
  src: string;
  time: number;
  x: number;
  trackWidth: number;
  active: boolean;
  /** Shown under the picture instead of the time in the recording (the live bar says how far behind live). */
  label?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  /** Where the copy last landed, so it only covers the storyboard tile when it shows this spot. */
  const [landed, setLanded] = useState<number | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const sharp = useRef(false);
  const target = useRef(0);
  const busy = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = (video: HTMLVideoElement) => {
    if (busy.current) clearTimeout(busy.current);
    busy.current = setTimeout(() => (busy.current = null), SEEK_GIVE_UP_MS);
    video.currentTime = Math.max(0, target.current);
  };

  // The copy of the recording, made at once and kept for the life of the bar.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onSeeked = () => {
      if (busy.current) clearTimeout(busy.current);
      busy.current = null;
      setReady(true);
      setLanded(video.currentTime);
      if (Math.abs(video.currentTime - target.current) > 0.5) go(video);
    };
    video.addEventListener("seeked", onSeeked);
    const stop = () => {
      video.removeEventListener("seeked", onSeeked);
      if (busy.current) clearTimeout(busy.current);
      busy.current = null;
      setReady(false);
      setLanded(null);
    };
    if (isPlainFile(src)) {
      video.src = src;
      return () => {
        stop();
        video.removeAttribute("src");
        video.load();
      };
    }
    const hls = new Hls({
      enableWorker: true,
      maxBufferLength: 20,
      maxMaxBufferLength: 30,
      backBufferLength: 60,
      startLevel: 0,
      capLevelToPlayerSize: false,
      ...vodLoaderConfig(src),
    });
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      hls.autoLevelCapping = 0;
    });
    hlsRef.current = hls;
    sharp.current = false;
    hls.loadSource(src);
    hls.attachMedia(video);
    return () => {
      stop();
      hls.destroy();
      hlsRef.current = null;
    };
  }, [src]);

  // Moves at once when nothing is in flight; otherwise the latest spot waits for the one on its way.
  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video) return;
    const hls = hlsRef.current;
    target.current = time;
    if (hls && sharp.current) {
      // A new spot starts rough again.
      hls.autoLevelCapping = 0;
      hls.currentLevel = 0;
      sharp.current = false;
    }
    if (!storyboard && !busy.current) go(video);
    const sharpen = setTimeout(() => {
      if (!hls || hls.levels.length < 2) return;
      let best = hls.levels.length - 1;
      hls.levels.forEach((level, i) => {
        if (level.height >= SHARP_HEIGHT && level.height < (hls.levels[best]?.height ?? Infinity)) best = i;
      });
      hls.autoLevelCapping = best;
      hls.currentLevel = best;
      sharp.current = true;
      go(video);
    }, SHARPEN_MS);
    return () => clearTimeout(sharpen);
  }, [active, time, storyboard]);

  const tile = storyboard ? storyboardTile(storyboard, time) : null;
  const showVideo = ready && (!storyboard || (landed !== null && Math.abs(landed - time) < 1));
  const left = Math.min(Math.max(x, WIDTH / 2), Math.max(WIDTH / 2, trackWidth - WIDTH / 2));
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute bottom-7 flex -translate-x-1/2 flex-col items-center gap-2 transition-opacity duration-150"
      style={{ left, width: WIDTH, opacity: active ? 1 : 0 }}
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-xl bg-black shadow-[0_18px_40px_-10px_rgb(0_0_0/0.9)]">
        {tile && storyboard && (
          <span
            className="absolute inset-0 bg-no-repeat"
            style={{
              backgroundImage: `url("${tile.sheet}")`,
              backgroundSize: `${storyboard.columns * WIDTH}px auto`,
              backgroundPosition: `-${tile.column * WIDTH}px -${(tile.row * storyboard.tileHeight * WIDTH) / storyboard.tileWidth}px`,
            }}
          />
        )}
        <video
          ref={videoRef}
          muted
          playsInline
          preload="auto"
          className="relative size-full object-cover"
          style={{ opacity: showVideo ? 1 : 0 }}
        />
      </span>
      <span className="rounded-full bg-black/70 px-3 py-0.5 font-mono text-base text-paper tabular backdrop-blur-sm">
        {label ?? formatDuration(time)}
      </span>
    </div>
  );
}
