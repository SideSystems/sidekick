import { memo } from "react";
import { Link } from "wouter";
import { LivePill } from "@/components/LiveSignal";
import { Skeleton } from "@/components/Skeleton";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { KickEvent } from "@/kick/unofficial/events";
import { t, tn } from "@/i18n";

const DAY_MS = 86_400_000;

/** "in 3 days" far off; a ticking "4:12:09" within the last day; null once it has started. */
export function startsIn(event: KickEvent, now: number): string | null {
  if (event.startsAt === null || event.startsAt <= now) return null;
  const left = event.startsAt - now;
  return left < DAY_MS ? formatDuration(left / 1000) : formatAgo(event.startsAt, now);
}

/** "Starts in 4:12:09", "Starts in 3 days"; "Starting soon" once the time is past but it isn't live yet. */
export function startsLabel(event: KickEvent, now: number): string {
  const left = startsIn(event, now);
  if (!left) return t("Starting soon");
  return event.startsAt! - now < DAY_MS ? t("Starts in {time}", { time: left }) : t("Starts {when}", { when: left });
}

/** The event's own tint behind its art, so a loading poster is already its colour. */
export function accentStyle(event: KickEvent) {
  return event.accent ? { backgroundColor: event.accent } : undefined;
}

/** Portrait key-art card for an event, with what is live (or when it starts) on it. */
export const EventCard = memo(function EventCard({ event, now, className }: { event: KickEvent; now: number; className?: string }) {
  return (
    <Link href={`/events/${event.slug}`} className={cn("group block rounded-xl outline-offset-4", className)}>
      <div
        className="relative aspect-[3/4] overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.06] transition-[transform,translate,box-shadow] duration-200 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)] group-hover:ring-signal-line"
        style={accentStyle(event)}
      >
        {event.posterUrl && (
          <img
            src={event.posterUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out-quick group-hover:scale-[1.04]"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          {event.phase === "live" ? (
            <>
              <LivePill />
              {event.liveCount > 0 && (
                <span className="rounded-[4px] bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper tabular">
                  {tn(event.liveCount, "{count} channel", "{count} channels")}
                </span>
              )}
            </>
          ) : event.phase === "pre" ? (
            <span className="rounded-[4px] bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-signal tabular">
              {startsLabel(event, now)}
            </span>
          ) : (
            <span className="rounded-[4px] bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-fog">{t("Ended")}</span>
          )}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-2.5 p-3">
          {event.logoUrl && (
            <img
              src={event.logoUrl}
              alt=""
              draggable={false}
              className="size-9 shrink-0 rounded-lg bg-ink object-cover ring-1 ring-white/10"
            />
          )}
          <div className="min-w-0">
            <p className="line-clamp-2 text-[0.8125rem] leading-tight font-semibold text-paper transition-colors duration-150 group-hover:text-signal">
              {event.title}
            </p>
            <p className="mt-0.5 truncate text-2xs text-mist">
              {[event.category?.name, event.views > 0 ? t("{count} watching", { count: formatViewers(event.views) }) : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
      </div>
    </Link>
  );
});

export function EventCardSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("aspect-[3/4] w-full rounded-xl", className)} />;
}

/** Posters side by side, as many as fit the width. */
export const EVENT_GRID = "grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-4 gap-y-5";
