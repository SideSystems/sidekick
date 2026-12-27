import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Pause, Play } from "lucide-react";
import { setMediaSound } from "@/features/player/audioEnhancer";
import { ICON_BUTTON, VolumeControl } from "@/features/player/PlayerControls";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { t } from "@/i18n";

/**
 * A video linked in chat, played in place with controls that look like the app's player. It starts muted, as the stream is usually
 * playing beside it, and its volume is its own.
 */
export function ChatVideo({
  url,
  blur,
  onEnlarge,
  onFailed,
  children,
}: {
  url: string;
  blur: boolean;
  onEnlarge(): void;
  onFailed(): void;
  /** A button placed in the top right corner, beside the one that enlarges. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [sound, setSound] = useState(() => ({ volume: useSettings.getState().volume, muted: true }));
  useEffect(() => {
    if (ref.current) setMediaSound(ref.current, sound);
  }, [sound]);

  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };
  const played = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <span className="group/save relative inline-flex max-w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/[0.08]">
      <video
        ref={ref}
        src={url}
        muted
        playsInline
        preload="metadata"
        onClick={toggle}
        onPlay={() => {
          setStarted(true);
          setPaused(false);
        }}
        onPause={() => setPaused(true)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onError={onFailed}
        className={cn(
          "block max-h-56 max-w-full cursor-pointer transition-[filter] duration-200",
          blur && !started && "blur-xl group-focus-within/save:blur-none group-hover/save:blur-none",
        )}
      />
      {!started ? (
        <>
          <button
            type="button"
            onClick={toggle}
            aria-label={t("Play video")}
            title={t("Play video")}
            className="group/play absolute inset-0 flex items-center justify-center bg-black/15 transition-colors duration-150 hover:bg-black/30"
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-black/60 text-paper ring-1 ring-white/15 backdrop-blur-sm transition-[scale,background-color,color] duration-150 ease-[var(--ease-out-quick)] group-hover/play:scale-110 group-hover/play:bg-signal group-hover/play:text-black">
              <Play className="size-5 translate-x-px fill-current" aria-hidden />
            </span>
          </button>
          {duration > 0 && (
            <span className="pointer-events-none absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-2xs text-paper tabular">
              {formatDuration(duration)}
            </span>
          )}
        </>
      ) : (
        <span
          className={cn(
            // The box only sizes the row by its width; clicks beside the controls still reach the video.
            "@container pointer-events-none absolute inset-0 flex flex-col justify-end transition-opacity duration-150",
            !paused && "opacity-0 group-focus-within/save:opacity-100 group-hover/save:opacity-100",
          )}
        >
          <span className="pointer-events-auto block bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pt-8 pb-1">
            <span className="group/seek relative flex h-3.5 items-center">
              <span className="relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] duration-100 group-hover/seek:h-1.5">
                <span className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${played}%` }} />
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute size-3 -translate-x-1/2 scale-0 rounded-full bg-signal shadow transition-transform duration-100 group-focus-within/seek:scale-100 group-hover/seek:scale-100"
                style={{ left: `${played}%` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.05}
                value={time}
                aria-label={t("Seek")}
                aria-valuetext={formatDuration(time)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setTime(next);
                  if (ref.current) ref.current.currentTime = next;
                }}
                className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
              />
            </span>
            <span className="flex items-center">
              <button type="button" onClick={toggle} aria-label={paused ? t("Play") : t("Pause")} className={ICON_BUTTON}>
                {paused ? <Play className="size-4 fill-current" aria-hidden /> : <Pause className="size-4 fill-current" aria-hidden />}
              </button>
              <VolumeControl own={{ ...sound, set: (volume, muted) => setSound({ volume, muted }) }} />
              <span className="ml-auto pr-1 font-mono text-2xs whitespace-nowrap text-paper/90 tabular @max-[240px]:hidden">
                {formatDuration(time)} <span className="text-paper/50">/ {formatDuration(duration)}</span>
              </span>
            </span>
          </span>
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          // The same video must not play twice.
          ref.current?.pause();
          onEnlarge();
        }}
        title={t("Enlarge video")}
        aria-label={t("Enlarge video")}
        className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-md bg-black/70 text-paper transition-colors duration-150 hover:bg-black/85"
      >
        <Maximize2 className="size-4" aria-hidden />
      </button>
      {/* Moved left of the button above. */}
      <span className="absolute top-0 right-[2.125rem]">{children}</span>
    </span>
  );
}
