import { useEffect, useReducer, useState, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { LatencyReserveSetting } from "@/features/settings/LatencyReserveSetting";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { usePlaybackStats } from "./playbackStats";
import { arrivalBars, canFollowStream, flowVerdict, type FlowPoint } from "./streamFlow";

const REDRAW_MS = 250;
const SPAN_MS = 60_000;
const WIDTH = 288;
const HEIGHT = 48;
/** Points further apart than this were not measured in between (paused, rewound): the line breaks. */
const GAP_MS = 1_000;
/** Less buffered than this: the picture stood still. */
const EMPTY_S = 0.05;
/** Video arriving slower than this share of real time counts as a dropout. */
const DROPOUT_SPEED = 0.5;

const VERDICTS = {
  measuring: { title: "Checking the stream…", text: "It takes a few seconds to see how evenly it arrives." },
  steady: { title: "The stream runs smoothly", text: "Video arrives evenly, so you watch as close to live as possible." },
  uneven: {
    title: "The stream arrives with dropouts",
    text: "Likely a weak upload on the streamer's side. A bigger buffer keeps the picture smooth.",
  },
  slow: { title: "The stream can't keep up", text: "Video arrives slower than it plays, so short freezes can't be fully avoided." },
} as const;

/** Everything about the latency in one place: how the stream is doing, what arrives, how far behind you are and how to change it. */
export function LatencyPanel({ onClose }: { onClose(): void }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(redraw, REDRAW_MS);
    return () => clearInterval(timer);
  }, []);
  const flow = usePlaybackStats((s) => s.flow);
  const unstable = usePlaybackStats((s) => s.unstable);
  const endToEnd = usePlaybackStats((s) => s.endToEndLatency);
  const jumpToLive = usePlaybackStats((s) => s.jumpToLive);
  const resetStability = usePlaybackStats((s) => s.resetStability);
  const auto = useSettings((s) => s.latencyAuto && s.latencyReducer);
  // On Linux the buffer is known too coarsely to draw or judge; only repeated stalls tell.
  const measured = canFollowStream();

  const points = flow?.history ?? [];
  const verdict = flow ? flowVerdict(flow, unstable) : "measuring";
  const ahead = points[points.length - 1]?.ahead;

  return (
    <div className="flex flex-col gap-4 p-4 text-xs text-mist">
      <div className="flex flex-col gap-1" role="status">
        <span className="flex items-center gap-2 text-sm font-semibold text-paper">
          <span className={cn("size-2 rounded-full", verdict === "steady" ? "bg-ok" : verdict === "measuring" ? "bg-fog" : "bg-amber")} />
          {t(VERDICTS[verdict].title)}
        </span>
        <span>{t(VERDICTS[verdict].text)}</span>
      </div>
      {measured && <Graphs points={points} />}
      <dl className="flex flex-col gap-1.5">
        <Row label={t("Behind the streamer")} value={endToEnd} />
        {!measured && <Row label={t("Buffered ahead")} value={ahead ?? null} />}
      </dl>
      {measured && auto && <LatencyReserveSetting />}
      <div className="flex justify-end gap-2">
        {unstable && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => resetStability?.()}
            title={t("Forget the stalls and try the normal latency target again.")}
          >
            {t("Try again")}
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => {
            jumpToLive?.();
            onClose();
          }}
        >
          {t("Jump to live")}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd className="font-mono tabular text-paper">{value === null ? "–" : `${value.toFixed(1)} s`}</dd>
    </div>
  );
}

function nearest(points: readonly FlowPoint[], at: number): FlowPoint | undefined {
  let best: FlowPoint | undefined;
  for (const point of points) if (!best || Math.abs(point.at - at) < Math.abs(best.at - at)) best = point;
  return best;
}

/** The last minute: the video that arrived and what is buffered from it, amber where either ran out. */
function Graphs({ points }: { points: readonly FlowPoint[] }) {
  /** Where the pointer is, 0..1 of the width. */
  const [pointer, setPointer] = useState<number | null>(null);
  const end = points[points.length - 1]?.at ?? 0;
  const start = end - SPAN_MS;
  const x = (at: number) => ((at - start) / SPAN_MS) * WIDTH;
  const hovered = pointer === null ? undefined : nearest(points, start + pointer * SPAN_MS);
  const shown = hovered ?? points[points.length - 1];
  const cursor = hovered && <line x1={x(hovered.at)} x2={x(hovered.at)} y2={HEIGHT} className="stroke-fog" />;
  const onPointerMove = (event: PointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setPointer((event.clientX - rect.left) / rect.width);
  };

  const top = Math.max(2, ...points.map((p) => p.ahead)) * 1.1;
  let line = "";
  points.forEach((p, i) => {
    const previous = points[i - 1];
    const joined = previous !== undefined && p.at - previous.at < GAP_MS;
    line += `${joined ? "L" : "M"}${x(p.at).toFixed(1)} ${(HEIGHT - (p.ahead / top) * HEIGHT).toFixed(1)}`;
  });

  return (
    <div className="flex flex-col gap-3" onPointerMove={onPointerMove} onPointerLeave={() => setPointer(null)}>
      <Graph label={t("Video coming from the streamer")}>
        {arrivalBars(points).map(({ from, to, speed }) => {
          const dropout = speed < DROPOUT_SPEED;
          // Real time is half the height; a burst after a dropout reaches the top.
          const height = dropout ? HEIGHT : (Math.min(speed, 2) / 2) * HEIGHT;
          return (
            <rect
              key={from}
              x={x(from) + 1}
              width={x(to) - x(from) - 2}
              y={HEIGHT - height}
              height={height}
              className={dropout ? "fill-amber/40" : "fill-ok-dim"}
            />
          );
        })}
        {cursor}
      </Graph>
      <Graph label={t("Buffered ahead")} value={shown && `${shown.ahead.toFixed(1)} s`}>
        {points.map((p) =>
          p.ahead < EMPTY_S ? <rect key={p.at} x={x(p.at)} width={2} height={HEIGHT} className="fill-amber/40" /> : null,
        )}
        <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-ok" />
        {cursor}
      </Graph>
      <div className="flex justify-between text-2xs text-fog">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-amber/40" /> {t("dropout")}
        </span>
        <span>{hovered ? t("{v1} s ago", { v1: Math.round((end - hovered.at) / 1000) }) : t("last minute")}</span>
      </div>
    </div>
  );
}

function Graph({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex justify-between">
        {label}
        {value && <span className="font-mono tabular text-paper">{value}</span>}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full overflow-hidden border-b border-seam-strong" role="img" aria-label={label}>
        {children}
      </svg>
    </figure>
  );
}
