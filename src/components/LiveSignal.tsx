import { formatUptime, formatViewers } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useNow } from "./useNow";
import { t } from "@/i18n";

/** Kick-style LIVE pill: green fill, ink text. */
export function LivePill({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center rounded-[4px] bg-signal px-1.5 text-[0.625rem] leading-none font-bold tracking-[0.06em] text-signal-ink",
        className,
      )}
    >
      {t("LIVE")}
    </span>
  );
}

/** The app's signature mark: LIVE pill, viewer count and a ticking uptime. */
export function LiveSignal({ viewers, startedAt, className }: { viewers: number; startedAt: string | null; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-xs", className)}>
      <LivePill />
      <span className="inline-flex items-center gap-1.5 tabular text-mist">
        <span data-decor-anim className="size-1.5 rounded-full bg-signal motion-safe:animate-[signal-pulse_2.4s_ease-in-out_infinite]" />
        {formatViewers(viewers)} {t("watching")}
      </span>
      {startedAt && <Uptime startedAt={startedAt} />}
    </span>
  );
}

export function Uptime({ startedAt, className }: { startedAt: string; className?: string }) {
  const now = useNow();
  const uptime = formatUptime(startedAt, now);
  if (!uptime) return null;
  return <span className={cn("font-mono text-2xs tabular text-fog", className)}>{uptime}</span>;
}

export function ViewerCount({ viewers, className }: { viewers: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs tabular text-mist", className)}>
      <span className="size-1.5 rounded-full bg-signal" />
      {formatViewers(viewers)}
    </span>
  );
}
