import { useEffect, useRef, type PointerEvent } from "react";
import { formatDuration } from "@/lib/format";
import { CLIP_MIN_S, CLIP_SOURCE_MAX_S, clampRange } from "@/kick/unofficial/clipCreate";
import { t } from "@/i18n";

type Drag = "start" | "end" | "move" | "scrub";

/** Ruler marks: a tick every 10 s, a label every 30 s. */
const TICK_S = 10;
const LABEL_S = 30;
/** A handle (14 px) plus the window's border (2 px): the playhead stays clear of both. */
const PLAYHEAD_INSET_PX = 16;

/** "-1:30" for 90 s before the end of the buffer, "live" at the end. */
function agoLabel(total: number, at: number): string {
  const ago = Math.round(total - at);
  return ago <= 0 ? "live" : `-${formatDuration(ago)}`;
}

/**
 * The clip's range over the last 3 minutes of the stream, as in a video editor: drag the window to move it,
 * its handles to trim it (10–180 s), anywhere else to scrub. Drags are applied once per frame, and the
 * playhead follows the video through `getTime` without re-rendering.
 */
export function ClipRangeBar({
  total,
  start,
  duration,
  getTime,
  onChange,
  onSeek,
  snap,
  offset,
}: {
  /** Seconds into the recording where the buffer starts: the ruler shows recording time instead of time before live. */
  offset?: number;
  total: number;
  start: number;
  duration: number;
  getTime(): number;
  onChange(range: { start: number; duration: number }): void;
  onSeek(time: number): void;
  /** Rounds a dragged range to Kick's segment edges; `adjust` is the side that gives way to the length limits. */
  snap?(start: number, end: number, adjust: "start" | "end"): { start: number; duration: number };
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: Drag; origin: number; start: number; end: number } | null>(null);
  const pending = useRef<{ range: { start: number; duration: number } | null; seek: number | null } | null>(null);
  const frame = useRef(0);
  const end = start + duration;
  const latest = useRef({ start, end });
  latest.current = { start, end };

  useEffect(() => {
    let id = 0;
    const tick = () => {
      const el = playheadRef.current;
      if (el) {
        // Inside the window, between its handles: the span shrinks by a handle (and border) on each side.
        const { start: from, end: to } = latest.current;
        const progress = Math.min(1, Math.max(0, (getTime() - from) / (to - from)));
        el.style.left = `calc(${(from / total) * 100}% + ${PLAYHEAD_INSET_PX}px + ${progress} * (${((to - from) / total) * 100}% - ${2 * PLAYHEAD_INSET_PX}px))`;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [getTime, total]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const emit = (range: { start: number; duration: number } | null, seek: number | null) => {
    pending.current = { range: range ?? pending.current?.range ?? null, seek: seek ?? pending.current?.seek ?? null };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const next = pending.current;
      pending.current = null;
      if (next?.range) onChange(next.range);
      if (next?.seek !== null && next?.seek !== undefined) onSeek(next.seek);
    });
  };

  const secondsAt = (event: PointerEvent): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(total, Math.max(0, ((event.clientX - rect.left) / rect.width) * total));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const kind = ((event.target as HTMLElement).closest("[data-drag]")?.getAttribute("data-drag") ?? "scrub") as Drag;
    event.currentTarget.setPointerCapture(event.pointerId);
    const now = secondsAt(event);
    drag.current = { kind, origin: now, start: latest.current.start, end: latest.current.end };
    if (kind === "scrub") emit(null, Math.min(latest.current.end, Math.max(latest.current.start, now)));
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const now = secondsAt(event);
    if (d.kind === "scrub") {
      emit(null, Math.min(latest.current.end, Math.max(latest.current.start, now)));
    } else {
      let range: { start: number; duration: number };
      if (d.kind === "move") {
        range = clampRange(d.start + (now - d.origin), d.end - d.start, total);
      } else if (d.kind === "start") {
        const nextStart = Math.max(0, d.end - CLIP_SOURCE_MAX_S, Math.min(now, d.end - CLIP_MIN_S));
        range = { start: nextStart, duration: d.end - nextStart };
      } else {
        const nextEnd = Math.min(total, d.start + CLIP_SOURCE_MAX_S, Math.max(now, d.start + CLIP_MIN_S));
        range = { start: d.start, duration: nextEnd - d.start };
      }
      if (snap) range = snap(range.start, range.start + range.duration, d.kind === "start" ? "start" : "end");
      emit(range, d.kind === "end" ? Math.max(range.start, range.start + range.duration - 0.5) : range.start);
    }
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const pct = (seconds: number) => `${(seconds / total) * 100}%`;
  const label = (seconds: number) => (offset === undefined ? agoLabel(total, seconds) : formatDuration(offset + seconds));
  const ticks = Array.from({ length: Math.floor(total / TICK_S) + 1 }, (_, i) => i * TICK_S);
  const handle =
    "absolute top-0 flex h-full w-3.5 cursor-ew-resize items-center justify-center bg-signal text-signal-ink transition-colors hover:bg-signal-hover";
  const grip = <span className="h-4 w-0.5 rounded-full bg-signal-ink/60 shadow-[3px_0_0_0_rgb(7_21_10/0.6)]" />;

  return (
    <div className="flex flex-col gap-1.5 select-none">
      <div
        ref={trackRef}
        className="relative touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="relative h-5 text-2xs text-fog">
          {ticks.map((t) => (
            <div key={t} className="absolute bottom-0 -translate-x-1/2" style={{ left: pct(t) }}>
              {t % LABEL_S === 0 && (
                <span className="absolute bottom-2 left-1/2 -translate-x-1/2 font-mono whitespace-nowrap tabular">{label(t)}</span>
              )}
              <span className={t % LABEL_S === 0 ? "block h-1.5 w-px bg-fog" : "block h-1 w-px bg-seam-strong"} />
            </div>
          ))}
        </div>

        <div className="relative h-14 cursor-pointer overflow-hidden rounded-lg bg-raised ring-1 ring-seam">
          <div
            className="absolute inset-0 opacity-60"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, var(--color-seam) 0, var(--color-seam) 1px, transparent 1px, transparent ${(TICK_S / total) * 100}%)`,
            }}
          />
          <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/60" style={{ width: pct(start) }} />
          <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/60" style={{ width: pct(total - end) }} />

          <div
            data-drag="move"
            className="absolute top-0 h-full cursor-grab overflow-hidden rounded-lg border-2 border-signal bg-signal/15 active:cursor-grabbing"
            style={{ left: pct(start), width: pct(duration) }}
          >
            <div
              data-drag="start"
              role="slider"
              aria-label={t("Clip start")}
              aria-valuemin={0}
              aria-valuemax={Math.round(total)}
              aria-valuenow={Math.round(start)}
              className={`${handle} left-0`}
            >
              {grip}
            </div>
            <div
              data-drag="end"
              role="slider"
              aria-label={t("Clip end")}
              aria-valuemin={0}
              aria-valuemax={Math.round(total)}
              aria-valuenow={Math.round(end)}
              className={`${handle} right-0`}
            >
              {grip}
            </div>
          </div>

          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 h-full w-0.5 -translate-x-1/2 bg-paper shadow-[0_0_6px_rgb(0_0_0/0.8)]"
          >
            <span className="absolute -top-px left-1/2 size-2 -translate-x-1/2 rounded-b-sm bg-paper" />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between font-mono text-2xs text-fog tabular">
        <span>{label(start)}</span>
        <span className="rounded-full bg-signal-soft px-2 py-0.5 text-signal">{duration.toFixed(1)} s</span>
        <span>{label(end)}</span>
      </div>
    </div>
  );
}
