import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { CLIP_SOURCE_MAX_S, bufferStart } from "@/kick/unofficial/clipCreate";
import { t } from "@/i18n";

/** Kick makes a new temporary clip for every move, so the choice settles before it is sent. */
const SETTLE_MS = 600;
const KEY_STEP_S = 60;

/** A faint mark every hour on long recordings, finer on short ones. */
function tickStep(duration: number): number {
  return duration > 3 * 3600 ? 3600 : duration > 3600 ? 1800 : 600;
}

/**
 * The whole recording, above the clip's own timeline: the 3 minutes Kick buffers for the clip sit in it as a window, and a
 * funnel under the bar shows that window opening into the timeline below. Click or drag to pick another part. `at` is the
 * moment the buffer is built around (150 s into it, see `bufferStart`); `onPick` gets the new one once the viewer stops.
 */
export function RecordingBar({ duration, at, onPick }: { duration: number; at: number; onPick(at: number): void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(at);
  /** Seconds under the pointer while it hovers the bar. */
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => setPending(at), [at]);

  useEffect(() => {
    if (pending === at || dragging) return;
    const id = setTimeout(() => onPick(pending), SETTLE_MS);
    return () => clearTimeout(id);
  }, [pending, at, dragging, onPick]);

  const secondsAt = (event: PointerEvent): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(duration, Math.max(0, ((event.clientX - rect.left) / rect.width) * duration));
  };
  // The window is centred on the pointer: `at` is 150 s into a 180 s buffer, so its middle is 60 s before `at`.
  const atFromPointer = (event: PointerEvent) => Math.min(duration, secondsAt(event) + CLIP_SOURCE_MAX_S / 2 - 30);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? KEY_STEP_S : event.key === "ArrowLeft" ? -KEY_STEP_S : 0;
    if (!step) return;
    event.preventDefault();
    setPending((p) => Math.min(duration, Math.max(0, p + step)));
  };

  const span = Math.max(1, duration);
  const from = bufferStart(pending);
  const to = Math.min(duration, from + CLIP_SOURCE_MAX_S);
  const fromPct = (from / span) * 100;
  const toPct = (to / span) * 100;
  const step = tickStep(duration);
  const ticks = Array.from({ length: Math.max(0, Math.ceil(duration / step) - 1) }, (_, i) => (i + 1) * step);
  // Moves glide into place; while dragged they follow the pointer exactly.
  const glide = dragging ? "" : "transition-[left,width,clip-path] duration-200 ease-out-quick";

  return (
    <div className="flex flex-col select-none">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-2xs text-fog">
        <span className="font-semibold tracking-[0.08em] uppercase">{t("Whole recording")}</span>
        <span className="font-mono tabular">
          <span className="text-mist">
            {formatDuration(from)} – {formatDuration(to)}
          </span>{" "}
          / {formatDuration(duration)}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={t("Part of the recording")}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(from)}
        aria-valuetext={formatDuration(from)}
        title={t("Drag to pick the part to clip")}
        className="group/rec relative h-7 cursor-pointer touch-none overflow-hidden rounded-lg bg-ink/60 ring-1 ring-seam transition-shadow outline-none hover:ring-seam-strong focus-visible:ring-signal"
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          setPending(atFromPointer(event));
        }}
        onPointerMove={(event) => {
          setHover(secondsAt(event));
          if (dragging) setPending(atFromPointer(event));
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={() => {
          setDragging(false);
          if (pending !== at) onPick(pending);
        }}
        onPointerCancel={() => setDragging(false)}
      >
        {ticks.map((tick) => (
          <span key={tick} aria-hidden className="absolute inset-y-2 w-px bg-white/[0.07]" style={{ left: `${(tick / span) * 100}%` }} />
        ))}
        {/* Already watched up to the window: a quiet fill, so the bar reads as a timeline. */}
        <span aria-hidden className={cn("absolute inset-y-0 left-0 bg-white/[0.04]", glide)} style={{ width: `${fromPct}%` }} />
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-0.5 min-w-2 rounded-md bg-signal/30 ring-2 ring-signal shadow-[0_0_12px_rgb(83_252_24/0.35)]",
            glide,
            dragging && "bg-signal/45",
          )}
          style={{ left: `${fromPct}%`, width: `${toPct - fromPct}%` }}
        />
        {hover !== null && !dragging && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-px bg-paper/60"
            style={{ left: `${(hover / span) * 100}%` }}
          >
            <span
              className={cn(
                "absolute top-1/2 -translate-y-1/2 rounded bg-graphite/95 px-1 font-mono text-[0.625rem] text-paper tabular ring-1 ring-seam-strong",
                hover / span > 0.85 ? "right-1.5" : "left-1.5",
              )}
            >
              {formatDuration(hover)}
            </span>
          </span>
        )}
      </div>
      {/* The window, widening into the clip's timeline underneath. */}
      <div
        aria-hidden
        className={cn("h-4 bg-gradient-to-b from-signal/25 to-signal/[0.03]", glide)}
        style={{ clipPath: `polygon(${fromPct}% 0, ${toPct}% 0, 100% 100%, 0 100%)` }}
      />
    </div>
  );
}
