import { useEffect, useState } from "react";
import { ChevronsLeft, ChevronsRight, VolumeX } from "lucide-react";
import { Volume1 } from "@/components/animate-ui/icons/volume-1";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

export type OsdEvent = { id: number; kind: "volume"; volume: number; muted: boolean } | { id: number; kind: "seek"; seconds: number };

const VISIBLE_MS = 900;

/**
 * Brief feedback over the video for keyboard actions: the volume level, or
 * the step through time. Repeated presses keep it up and animate the level.
 */
export function PlayerOsd({ event }: { event: OsdEvent | null }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!event) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [event]);
  if (!event) return null;

  if (event.kind === "seek") {
    const forward = event.seconds > 0;
    const Icon = forward ? ChevronsRight : ChevronsLeft;
    return (
      <div
        className={cn(
          "pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-full bg-black/60 px-3.5 py-2 text-sm font-semibold text-paper backdrop-blur-sm",
          "[[data-bp]_&]:gap-3 [[data-bp]_&]:px-8 [[data-bp]_&]:py-4 [[data-bp]_&]:text-3xl",
          "transition-opacity duration-200",
          forward ? "right-[12%]" : "left-[12%]",
          visible ? "opacity-100" : "opacity-0",
        )}
      >
        {!forward && (
          <Icon key={event.id} className="size-5 [[data-bp]_&]:size-9 motion-safe:animate-[osd-nudge-left_240ms_var(--ease-out-quick)]" />
        )}
        <span className="tabular">
          {forward ? "+" : "−"}
          {Math.abs(event.seconds)} s
        </span>
        {forward && (
          <Icon key={event.id} className="size-5 [[data-bp]_&]:size-9 motion-safe:animate-[osd-nudge-right_240ms_var(--ease-out-quick)]" />
        )}
      </div>
    );
  }

  const level = event.muted ? 0 : event.volume;
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  return (
    <div
      role="status"
      aria-label={t("Volume {v1}%", { v1: Math.round(level * 100) })}
      className={cn(
        "pointer-events-none absolute top-[14%] left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/60 py-2 pr-4 pl-3 backdrop-blur-sm",
        "[[data-bp]_&]:gap-5 [[data-bp]_&]:py-4 [[data-bp]_&]:pr-7 [[data-bp]_&]:pl-6 [[data-bp]_&]:[&_svg]:size-9 [[data-bp]_&]:[&_.h-1]:h-2 [[data-bp]_&]:[&_.h-1]:w-56 [[data-bp]_&]:[&_span]:w-16 [[data-bp]_&]:[&_span]:text-2xl",
        "transition-[opacity,scale] duration-200 ease-[var(--ease-out-quick)]",
        visible ? "scale-100 opacity-100" : "scale-95 opacity-0",
      )}
    >
      <Icon className="size-5 text-paper" />
      <div className="h-1 w-28 overflow-hidden rounded-full bg-white/20">
        <div className="h-full rounded-full bg-signal transition-[width] duration-150 ease-out" style={{ width: `${level * 100}%` }} />
      </div>
      <span className="w-9 text-right font-mono text-xs text-paper tabular">{Math.round(level * 100)}%</span>
    </div>
  );
}
