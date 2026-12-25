import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Play } from "lucide-react";
import { useClipSource } from "@/features/channel/ClipModal";
import { setMediaSound } from "@/features/player/audioEnhancer";
import type { MediaPlayer } from "@/features/player/mediaPlayer";
import { MediaView } from "@/features/player/MediaView";
import type { OwnVolume } from "@/features/player/PlayerControls";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { t } from "@/i18n";
import { followPause, reelWish, resume, togglePlayback } from "./reelPlayback";
import type { FeedKind, Reel } from "./reelsFeed";
import { markSeen } from "./reelsStore";

const nothing = () => undefined;

/**
 * The clip's player: plays (from the start) while its reel is the one in view, with the reels' sound. Click pauses. The neighbours
 * are open and wait at their start, so scrolling to one starts it at once.
 */
export function ReelVideo({
  reel,
  kind,
  active,
  settled,
  player,
  own,
}: {
  reel: Reel;
  kind: FeedKind;
  active: boolean;
  /** The feed stands still. */
  settled: boolean;
  /** Set to what plays while this is the reel in view, for the feed's keys. */
  player: RefObject<MediaPlayer | null>;
  own: OwnVolume;
}) {
  const { clip } = reel;
  const { src } = useClipSource(clip);
  const progress = useRef<HTMLDivElement>(null);
  const [media, setMedia] = useState<MediaPlayer | null>(null);
  const [inMpv, setInMpv] = useState(false);
  /** It has a picture to show. */
  const [ready, setReady] = useState(false);
  /** Stopped while in view: by a click, or by the system. */
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  /** mpv could not play it: hls.js tries. */
  const [withoutMpv, setWithoutMpv] = useState(false);
  // The second it was left at, when this is the clip the viewer comes back to.
  const [startAt] = useState(() => (resume[kind]?.clipId === clip.id ? resume[kind].time : 0));
  const { play, shown } = reelWish({ active, settled, pausedByUser: paused });

  const silenced = usePlaybackStats((s) => s.silenced);
  useEffect(() => {
    if (media) setMediaSound(media, { volume: own.volume, muted: own.muted || silenced });
  }, [media, own.volume, own.muted, silenced]);

  useEffect(() => {
    if (!media) return;
    if (play) void media.play().catch(() => undefined);
    else media.pause();
  }, [media, src, play]);

  useEffect(() => (media && active ? followPause(media, setPaused) : undefined), [media, active]);

  // Left behind: the next time it starts over.
  useEffect(() => {
    if (active) return;
    setPaused(false);
    if (media && media.currentTime > 0) media.currentTime = 0;
  }, [active, media]);

  useEffect(() => {
    if (!active) return;
    player.current = media;
    return () => {
      if (player.current === media) player.current = null;
    };
  }, [active, media, player]);

  useEffect(() => {
    if (!media) return;
    const onReady = () => setReady(true);
    const onTime = () => {
      const { currentTime, duration } = media;
      if (progress.current && duration) progress.current.style.width = `${(currentTime / duration) * 100}%`;
      // Past the first moment only: a clip that starts and stops at once while the feed scrolls back must not take the place.
      if (active && currentTime > 0.5) resume[kind] = { clipId: clip.id, time: currentTime };
      // Watched for a moment: the feeds leave it out from their next refresh on.
      if (active && currentTime > 3) markSeen(clip.id);
    };
    media.addEventListener("canplay", onReady);
    media.addEventListener("timeupdate", onTime);
    return () => {
      media.removeEventListener("canplay", onReady);
      media.removeEventListener("timeupdate", onTime);
    };
  }, [media, active, kind, clip.id]);

  const toggle = () => media && togglePlayback(media);
  const covered = !ready || (inMpv && !shown);

  return (
    <>
      {src && (
        <div className="size-full cursor-pointer">
          <MediaView
            src={src}
            startAt={startAt}
            native={!withoutMpv}
            autoplay={false}
            loop="all"
            fit="zoom"
            shown={shown}
            onMedia={(next, video) => {
              setMedia(next);
              setInMpv(next !== null && video === null);
              setReady(false);
            }}
            onQualities={nothing}
            onLevel={nothing}
            onFailed={() => (inMpv ? setWithoutMpv(true) : setFailed(true))}
            onClick={toggle}
          />
        </div>
      )}
      {covered && clip.thumbnailUrl && (
        <img src={clip.thumbnailUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" />
      )}
      {paused && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-black/60 backdrop-blur-sm">
            <Play className="size-7 fill-current text-paper" />
          </span>
        </span>
      )}
      {failed && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/70 text-[0.8125rem] text-mist">
          {t("This clip won't play.")}
        </span>
      )}
      <SeekBar media={media} progress={progress} />
    </>
  );
}

/** The clip's timeline along the bottom edge: thicker under the pointer; a click or a drag moves the clip there. */
function SeekBar({ media, progress }: { media: MediaPlayer | null; progress: RefObject<HTMLDivElement | null> }) {
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  // Measured on the track, which sits inside the clip's rounded edge (the handle would be cut off on the very edge).
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = (track.current ?? event.currentTarget).getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return { fraction, x: event.clientX - box.left };
  };
  const seek = (event: PointerEvent<HTMLDivElement>) => {
    if (!media?.duration) return;
    const { fraction } = at(event);
    media.currentTime = fraction * media.duration;
    // The bar follows the pointer at once; the video's own time updates come a few times a second, and later while it seeks.
    if (progress.current) progress.current.style.width = `${fraction * 100}%`;
  };
  return (
    <div
      role="slider"
      aria-label={t("Seek")}
      aria-valuemin={0}
      aria-valuemax={Math.round(media?.duration || 0)}
      aria-valuenow={Math.round(media?.currentTime ?? 0)}
      tabIndex={-1}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        seek(event);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event);
        const { fraction, x } = at(event);
        setHover({ x, time: fraction * (media?.duration || 0) });
      }}
      onPointerLeave={() => setHover(null)}
      className="group/seek absolute inset-x-0 bottom-0 z-10 flex h-9 cursor-pointer touch-none items-end px-4 pb-3"
    >
      <div
        ref={track}
        className={cn(
          "relative h-1 w-full rounded-full bg-white/25 transition-[height] duration-150 group-hover/seek:h-1.5",
          dragging && "h-1.5",
        )}
      >
        <div ref={progress} className="relative h-full w-0 rounded-full bg-signal">
          {/* The handle at the playhead: shown under the pointer and while dragging. */}
          <span
            className={cn(
              "absolute top-1/2 right-0 size-3.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-signal shadow-[0_0_0_3px_rgb(0_0_0/0.35)] transition-transform duration-150",
              dragging ? "scale-110" : "scale-0 group-hover/seek:scale-100",
            )}
          />
        </div>
      </div>
      {hover && (
        <span
          className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 text-2xs font-medium text-paper tabular"
          style={{ left: `calc(1rem + ${hover.x}px)` }}
        >
          {formatDuration(hover.time)}
        </span>
      )}
    </div>
  );
}
