import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";
import { Button } from "@/components/Button";
import { LivePill } from "@/components/LiveSignal";
import { SectionLabel } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import type { KickEvent } from "@/kick/unofficial/events";
import { useEvents } from "./useEvents";
import { accentStyle, EVENT_GRID, EventCard, EventCardSkeleton } from "./EventCard";
import { t, tn } from "@/i18n";

export { useEvents };

const ROTATE_MS = 8_000;

/** kick.com/events: the featured ones as a rotating spotlight, then what is on now and what is coming. */
export function EventsPage() {
  const featured = useEvents("featured");
  const live = useEvents("live");
  const upcoming = useEvents("upcoming");
  const now = useNow();
  return (
    <Panel>
      <div className="mx-auto flex max-w-[1800px] flex-col gap-10 px-8 py-8">
        <header>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t("Events")}</h1>
          <p className="mt-0.5 text-[0.8125rem] text-fog">
            {t("Launches, RP servers and tournaments: everyone taking part, in one place.")}
          </p>
        </header>
        {featured.data && featured.data.length > 0 ? (
          <Spotlight events={featured.data} />
        ) : featured.isPending ? (
          <Skeleton className="aspect-[16/7] max-h-[560px] w-full rounded-2xl" />
        ) : null}
        <EventList title={t("Live now")} query={live} now={now} empty={t("No event is live right now.")} />
        <EventList title={t("Upcoming")} query={upcoming} now={now} empty={t("Nothing announced yet.")} />
      </div>
    </Panel>
  );
}

function EventList({ title, query, now, empty }: { title: string; query: ReturnType<typeof useEvents>; now: number; empty: string }) {
  return (
    <section className="flex flex-col gap-4">
      <SectionLabel count={query.data?.length}>{title}</SectionLabel>
      {query.error && !query.data ? (
        <div className="flex items-center gap-3 text-[0.8125rem] text-fog">
          {describeError(query.error)}
          <Button size="sm" onClick={() => void query.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : query.data?.length === 0 ? (
        <p className="text-[0.8125rem] text-fog">{empty}</p>
      ) : (
        <div className={EVENT_GRID}>
          {query.data
            ? query.data.map((event) => <EventCard key={event.id} event={event} now={now} />)
            : Array.from({ length: 6 }, (_, i) => <EventCardSkeleton key={i} />)}
        </div>
      )}
    </section>
  );
}

/** The featured events, one at a time over their 16:9 art; hovering holds it, the tabs below pick one. */
function Spotlight({ events }: { events: KickEvent[] }) {
  const [, navigate] = useLocation();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const current = events[Math.min(index, events.length - 1)]!;

  useEffect(() => {
    if (paused || events.length < 2) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % events.length), ROTATE_MS);
    return () => clearTimeout(timer);
  }, [index, paused, events.length]);

  const open = () => navigate(`/events/${current.slug}`);
  return (
    <section
      aria-label={t("Featured events")}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="flex flex-col gap-3"
    >
      <div
        key={current.id}
        role="link"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => e.key === "Enter" && open()}
        className="group relative aspect-[16/7] max-h-[560px] min-h-[280px] w-full cursor-pointer overflow-hidden rounded-2xl bg-raised ring-1 ring-white/[0.06] motion-safe:animate-[fade-in_400ms_ease-out]"
        style={accentStyle(current)}
      >
        {(current.promoUrl ?? current.backgroundUrl) && (
          <img
            src={current.promoUrl ?? current.backgroundUrl ?? undefined}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-cover transition-transform duration-[1600ms] ease-out group-hover:scale-[1.03]"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/40 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
        <div className="absolute inset-y-0 left-0 flex max-w-xl flex-col justify-end gap-3 p-8">
          <div className="flex items-center gap-2">
            {current.phase === "live" && <LivePill />}
            {current.category && <span className="text-xs font-semibold text-signal">{current.category.name}</span>}
          </div>
          <div className="flex items-center gap-3">
            {current.logoUrl && <img src={current.logoUrl} alt="" draggable={false} className="size-12 rounded-xl ring-1 ring-white/15" />}
            <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-paper">{current.title}</h2>
          </div>
          {current.description && <p className="line-clamp-3 text-[0.875rem] leading-relaxed text-paper/85">{current.description}</p>}
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex shrink-0 items-center gap-2 rounded-xl bg-signal px-4 py-2.5 text-[0.8125rem] font-bold text-signal-ink shadow-[var(--shadow-glow)] transition-[background-color,scale] duration-150 group-hover:bg-signal-hover group-active:scale-[0.98]">
              {t("Open event")} <ChevronRight className="size-4" />
            </span>
            <span className="text-xs text-mist tabular">
              {current.liveCount > 0 && tn(current.liveCount, "{count} channel live", "{count} channels live")}
              {current.liveCount > 0 && current.views > 0 && " · "}
              {current.views > 0 && t("{count} watching", { count: formatViewers(current.views) })}
            </span>
          </div>
        </div>
      </div>
      {events.length > 1 && (
        <div role="tablist" aria-label={t("Featured events")} className="flex gap-2">
          {events.map((event, i) => (
            <button
              key={event.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              onClick={() => setIndex(i)}
              className={cn(
                "relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-2.5 py-2 text-left ring-1 transition-colors duration-150",
                i === index ? "bg-raised ring-signal-line" : "bg-raised/40 ring-white/[0.04] hover:bg-raised",
              )}
            >
              {event.logoUrl && <img src={event.logoUrl} alt="" draggable={false} className="size-6 shrink-0 rounded-md" />}
              <span className={cn("truncate text-xs font-semibold", i === index ? "text-signal" : "text-paper")}>{event.title}</span>
              {i === index && !paused && (
                <span
                  key={index}
                  aria-hidden
                  className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-signal motion-safe:animate-[hero-progress_linear_forwards]"
                  style={{ animationDuration: `${ROTATE_MS}ms` }}
                />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
