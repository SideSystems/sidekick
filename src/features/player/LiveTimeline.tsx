import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useUi } from "@/app/ui";
import { seekSeconds } from "@/features/bigpicture/playerNav";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import type { PlaybackEngine } from "./playbackEngine";
import { TimelinePreview } from "./TimelinePreview";
import { t } from "@/i18n";

/**
 * The broadcast so far, from its start to the live edge. Click or drag to
 * rewind (seeks happen on release: each one may load the recording); the
 * far right is live. Hovering shows how far behind live a point is.
 */
const KEY_SEEK_S = 10;

export function LiveTimeline({ engine, startedAt }: { engine: PlaybackEngine; startedAt: number }) {
  useNow();
  usePlaybackTime(engine);
  const trackRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [warm, setWarm] = useState(false);
  const bigPicture = useUi((s) => s.bigPicture);
  const source = engine.recordingSource;

  const edge = engine.liveEdge;
  const span = Math.max(1, edge - startedAt);
  const position = Math.min(edge, engine.displayPosition);
  const played = Math.min(1, Math.max(0, (position - startedAt) / span));

  const ratioAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 1;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag(ratioAt(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const ratio = ratioAt(event.clientX);
    setHover(ratio);
    setWarm(true);
    if (drag !== null) setDrag(ratio);
  };
  const onPointerUp = () => {
    if (drag !== null) engine.seekToWall(startedAt + drag * span);
    setDrag(null);
  };

  // Big Picture: the bar takes the keyboard focus (Up from the picture); Left and Right rewind and wind on.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    if (event.key === "ArrowRight" && !engine.timeshifted) return;
    const step = seekSeconds(event, KEY_SEEK_S);
    engine.seekBy(event.key === "ArrowRight" ? step : -step);
  };

  const shown = drag ?? played;
  const preview = drag ?? hover;
  const previewBehind = preview === null ? 0 : (1 - preview) * span;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={bigPicture ? 0 : -1}
      data-player-timeline
      onKeyDown={onKeyDown}
      aria-label={t("Rewind")}
      aria-valuemin={0}
      aria-valuemax={Math.round(span / 1000)}
      aria-valuenow={Math.round((position - startedAt) / 1000)}
      aria-valuetext={engine.timeshifted ? t("{v1} behind live", { v1: formatDuration((edge - position) / 1000) }) : t("Live")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => setHover(null)}
      className="group/seek relative mx-1 flex h-4 cursor-pointer items-center outline-none"
    >
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-100 group-hover/seek:h-1.5 group-focus-visible/seek:h-2">
        {preview !== null && <div className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${preview * 100}%` }} />}
        <div className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${shown * 100}%` }} />
      </div>
      <span
        className={cn(
          "pointer-events-none absolute size-3 -translate-x-1/2 rounded-full bg-signal shadow transition-transform duration-100",
          drag !== null ? "scale-100" : "scale-0 group-hover/seek:scale-100 group-focus-visible/seek:scale-150",
        )}
        style={{ left: `${shown * 100}%` }}
      />
      {source
        ? // Made on the first hover, not when the bar appears: the recording is only fetched for someone who looks.
          warm && (
            <TimelinePreview
              src={source}
              time={((preview ?? 1) * span) / 1000}
              x={(preview ?? 0) * (trackRef.current?.clientWidth ?? 0)}
              trackWidth={trackRef.current?.clientWidth ?? 0}
              active={preview !== null}
              label={previewBehind < 3_000 ? t("Live") : `−${formatDuration(previewBehind / 1000)}`}
            />
          )
        : preview !== null && (
            <span
              className="pointer-events-none absolute bottom-5 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-2xs whitespace-nowrap text-paper tabular"
              style={{ left: `${Math.min(97, Math.max(3, preview * 100))}%` }}
            >
              {previewBehind < 3_000 ? t("Live") : `−${formatDuration(previewBehind / 1000)}`}
            </span>
          )}
    </div>
  );
}

/** Re-renders on the playback's own clock (a video's timeupdate, ~4×/s, and seeks). */
function usePlaybackTime(engine: PlaybackEngine) {
  const [, rerender] = useState(0);
  useEffect(() => engine.on("time", () => rerender((n) => n + 1)), [engine]);
}
