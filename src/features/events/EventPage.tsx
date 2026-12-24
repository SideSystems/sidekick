import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users, Volume2, VolumeX } from "lucide-react";
import { Link, useLocation } from "wouter";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Play } from "@/components/animate-ui/icons/play";
import { Avatar } from "@/components/Avatar";
import { LivePill } from "@/components/LiveSignal";
import { Notice, SectionLabel } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { StreamCardSkeleton, StreamCardView } from "@/features/channel/StreamCardView";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo, formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import type { StreamCard } from "@/kick/types";
import type { ChannelClip } from "@/kick/unofficial/channelMedia";
import { getEvent, getEventClips, getEventStreams, type KickEvent } from "@/kick/unofficial/events";
import { ClipModal } from "@/features/channel/ClipModal";
import { MediaCard, MediaGrid } from "@/features/channel/ChannelMedia";
import { LivePreview } from "@/features/home/LivePreview";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { startsIn, startsLabel } from "./EventCard";
import { getLanguage, t, tn } from "@/i18n";

const STREAMS_REFRESH_MS = 60_000;
const STAGE_LIST = 8;
/** Let the stage settle before starting video, so clicking through the list doesn't spin up every stream. */
const PREVIEW_DELAY_MS = 700;

/** One event, like kick.com/events/{slug}: its art as the backdrop, a live stage of the streams taking part, then all of them and its clips. */
export function EventPage({ slug }: { slug: string }) {
  const event = useQuery({
    queryKey: ["event", slug],
    queryFn: () => getEvent(slug),
    staleTime: 60_000,
    refetchInterval: STREAMS_REFRESH_MS,
  });
  const data = event.data;
  if (data === null) {
    return (
      <Panel>
        <div className="p-8">
          <Notice title={t("No event called “{slug}”", { slug })}>{t("It may have ended or been renamed. See all events.")}</Notice>
        </div>
      </Panel>
    );
  }
  return (
    <Panel>
      <div className="relative isolate min-h-full">
        {data && <Backdrop event={data} />}
        <div className="mx-auto flex max-w-[1800px] flex-col gap-8 px-8 py-8">
          <Link
            href="/events"
            className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-mist transition-colors hover:text-paper"
          >
            <ArrowLeft animateOnHover animateOnTap className="size-3.5" />
            {t("Events")}
          </Link>
          {event.error && !data ? (
            <p className="text-[0.8125rem] text-fog">{describeError(event.error)}</p>
          ) : data ? (
            <>
              <EventHeader event={data} />
              <EventBody event={data} />
            </>
          ) : (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-10 w-96" />
              <Skeleton className="h-4 w-72" />
              <Skeleton className="mt-4 aspect-[16/7] w-full rounded-2xl" />
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** The event's 4K art behind the top of the page, fading into the panel, tinted with its own colour. */
function Backdrop({ event }: { event: KickEvent }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[620px] overflow-hidden">
      {event.accent && (
        <div
          className="absolute inset-0 opacity-40"
          style={{ background: `radial-gradient(80% 90% at 70% 0%, ${event.accent}, transparent 70%)` }}
        />
      )}
      {(event.backgroundUrl ?? event.promoUrl) && (
        <img
          src={event.backgroundUrl ?? event.promoUrl ?? undefined}
          alt=""
          draggable={false}
          className="size-full object-cover opacity-35 [mask-image:linear-gradient(to_bottom,black_30%,transparent)] motion-safe:animate-[fade-in_800ms_ease-out]"
        />
      )}
    </div>
  );
}

function dateRange(event: KickEvent): string | null {
  if (event.startsAt === null) return null;
  const format = new Intl.DateTimeFormat(getLanguage(), { day: "numeric", month: "short" });
  return event.endsAt !== null && event.endsAt > event.startsAt
    ? format.formatRange(event.startsAt, event.endsAt)
    : format.format(event.startsAt);
}

function EventHeader({ event }: { event: KickEvent }) {
  const now = useNow();
  const dates = dateRange(event);
  return (
    <header className="flex flex-col gap-4 motion-safe:animate-[fade-in_400ms_ease-out]">
      <div className="flex items-center gap-4">
        {event.logoUrl ? (
          <img
            src={event.logoUrl}
            alt=""
            draggable={false}
            className="size-16 shrink-0 rounded-2xl bg-ink shadow-lg ring-1 ring-white/15"
          />
        ) : null}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {event.phase === "live" ? (
              <LivePill />
            ) : event.phase === "pre" ? (
              <span className="rounded-[4px] bg-signal/15 px-1.5 py-0.5 text-2xs font-bold text-signal tabular">
                {startsLabel(event, now)}
              </span>
            ) : (
              <span className="rounded-[4px] bg-raised px-1.5 py-0.5 text-2xs font-bold text-fog">{t("Ended")}</span>
            )}
            {event.category && (
              <Link href={`/category/${event.category.slug}`} className="text-xs font-semibold text-signal hover:underline">
                {event.category.name}
              </Link>
            )}
            {dates && <span className="text-xs text-mist">{dates}</span>}
          </div>
          <h1 className="mt-1 font-display text-4xl font-semibold tracking-[-0.025em] text-paper">{event.title}</h1>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.8125rem] text-mist">
        {event.organiser && (
          <Link href={`/c/${event.organiser.slug}`} className="flex items-center gap-2 transition-colors hover:text-paper">
            <Avatar src={event.organiser.avatarUrl} name={event.organiser.name} size={22} />
            <span>{t("Organised by {name}", { name: event.organiser.name })}</span>
          </Link>
        )}
        {event.liveCount > 0 && (
          <span className="flex items-center gap-1.5 tabular">
            <span className="size-1.5 rounded-full bg-signal" />
            {tn(event.liveCount, "{count} channel live", "{count} channels live")}
          </span>
        )}
        {event.views > 0 && <span className="tabular">{t("{count} watching", { count: formatViewers(event.views) })}</span>}
      </div>
      {event.description && <p className="max-w-3xl text-[0.875rem] leading-relaxed text-paper/80">{event.description}</p>}
    </header>
  );
}

function EventBody({ event }: { event: KickEvent }) {
  const streams = useQuery({
    queryKey: ["event", event.slug, "streams"],
    queryFn: () => getEventStreams(event),
    enabled: event.phase !== "pre" || event.liveCount > 0,
    staleTime: 30_000,
    refetchInterval: STREAMS_REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  const list = streams.data ?? [];
  return (
    <>
      {event.phase === "pre" && list.length === 0 ? (
        <Countdown event={event} />
      ) : streams.isPending ? (
        <Skeleton className="aspect-[16/7] w-full rounded-2xl" />
      ) : list.length > 0 ? (
        <Stage streams={list} />
      ) : null}
      {list.length > 0 && (
        <section className="flex flex-col gap-4">
          <SectionLabel count={list.length}>{t("Live channels")}</SectionLabel>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-5 gap-y-7">
            {list.map((stream) => (
              <StreamCardView key={stream.slug} stream={stream} />
            ))}
          </div>
        </section>
      )}
      {streams.isPending && event.phase === "live" && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-5 gap-y-7">
          {Array.from({ length: 4 }, (_, i) => (
            <StreamCardSkeleton key={i} />
          ))}
        </div>
      )}
      {streams.error && !streams.data && <p className="text-[0.8125rem] text-fog">{describeError(streams.error)}</p>}
      <Clips slug={event.slug} />
    </>
  );
}

/** Before it starts: a big clock counting down over the event's colours. */
function Countdown({ event }: { event: KickEvent }) {
  const now = useNow();
  const left = startsIn(event, now);
  return (
    <section className="grid place-items-center gap-2 rounded-2xl bg-raised/60 px-8 py-14 text-center ring-1 ring-white/[0.06] backdrop-blur-sm">
      <p className="text-xs font-semibold tracking-[0.14em] text-signal uppercase">{left ? t("Starts") : t("Starting soon")}</p>
      {left && <p className="font-display text-6xl font-semibold tracking-[-0.03em] text-paper tabular">{left}</p>}
      {event.startsAt !== null && (
        <p className="text-[0.8125rem] text-mist">
          {new Intl.DateTimeFormat(getLanguage(), {
            weekday: "long",
            day: "numeric",
            month: "long",
            hour: "2-digit",
            minute: "2-digit",
          }).format(event.startsAt)}
        </p>
      )}
    </section>
  );
}

/**
 * The live stage: the picked stream big, playing muted (sound on a click), and the most watched ones beside it to switch between,
 * so the whole event can be zapped through without leaving the page.
 */
function Stage({ streams }: { streams: StreamCard[] }) {
  const [, navigate] = useLocation();
  const [picked, setPicked] = useState<string | null>(null);
  const shown = streams.slice(0, STAGE_LIST);
  const current = streams.find((s) => s.slug === picked) ?? streams[0]!;
  const miniPlaying = usePlayerDock((s) => s.slug !== null);
  const [ready, setReady] = useState(false);
  const [sound, setSound] = useState(false);
  useEffect(() => {
    setReady(false);
    const timer = setTimeout(() => setReady(true), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [current.slug]);
  const watch = () => navigate(`/c/${current.slug}`);

  return (
    <section aria-label={t("Live stage")} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div
        key={current.slug}
        role="link"
        tabIndex={0}
        onClick={watch}
        onKeyDown={(e) => e.key === "Enter" && watch()}
        className="group relative aspect-video max-h-[680px] w-full cursor-pointer overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.08] shadow-2xl motion-safe:animate-[fade-in_300ms_ease-out]"
      >
        {current.thumbnailUrl && (
          <img src={current.thumbnailUrl} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
        )}
        {/* A stream already playing (mini player) keeps the CPU; no second video then. */}
        {ready && !miniPlaying && <LivePreview slug={current.slug} minHeight={480} maxHeight={1080} volume={sound ? 0.6 : 0} />}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30" />
        <div className="absolute top-4 left-4 flex items-center gap-2">
          <LivePill />
          <span className="flex items-center gap-1 rounded-[5px] bg-black/60 px-2 py-0.5 text-2xs font-semibold text-paper backdrop-blur-sm tabular">
            <Users className="size-3" />
            {formatViewers(current.viewers)}
          </span>
          {current.mature && (
            <span className="rounded-[5px] bg-black/60 px-2 py-0.5 text-2xs font-bold text-alert backdrop-blur-sm">18+</span>
          )}
        </div>
        {!miniPlaying && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSound(!sound);
            }}
            aria-label={sound ? t("Mute the preview") : t("Unmute the preview")}
            aria-pressed={sound}
            title={sound ? t("Mute") : t("Unmute")}
            className="absolute top-3.5 right-4 grid size-8 place-items-center rounded-full bg-black/60 text-paper backdrop-blur-sm transition-colors duration-150 hover:bg-black/80"
          >
            {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 p-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar src={current.avatarUrl} name={current.username} size={44} live />
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-semibold tracking-[-0.01em] text-paper">{current.username}</p>
              <p className="line-clamp-1 text-[0.8125rem] text-paper/85">{current.title}</p>
            </div>
          </div>
          <span className="flex shrink-0 items-center gap-2 rounded-xl bg-signal px-4 py-2.5 text-[0.8125rem] font-bold text-signal-ink shadow-[var(--shadow-glow)] transition-[background-color,scale] duration-150 group-hover:bg-signal-hover group-active:scale-[0.98]">
            <Play animateOnHover animateOnTap className="size-4 fill-current" />
            {t("Watch now")}
          </span>
        </div>
      </div>
      <ol className="flex max-h-[680px] min-h-0 flex-col gap-2 overflow-y-auto [scrollbar-width:thin] lg:aspect-auto">
        {shown.map((stream, i) => {
          const active = stream.slug === current.slug;
          return (
            <li key={stream.slug}>
              <button
                type="button"
                onClick={() => setPicked(stream.slug)}
                aria-pressed={active}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 transition-colors duration-150",
                  active ? "bg-raised ring-signal-line" : "bg-raised/40 ring-white/[0.04] hover:bg-raised",
                )}
              >
                <span className="w-4 shrink-0 text-center font-mono text-2xs text-fog tabular">{i + 1}</span>
                <span className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-ink">
                  {stream.thumbnailUrl && (
                    <img src={stream.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[0.8125rem] font-semibold", active ? "text-signal" : "text-paper")}>
                    {stream.username}
                  </span>
                  <span className="block truncate text-2xs text-fog">{stream.title}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-2xs text-mist tabular">
                    <span className="size-1.5 rounded-full bg-signal" />
                    {formatViewers(stream.viewers)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Clips({ slug }: { slug: string }) {
  const clips = useQuery({ queryKey: ["event", slug, "clips"], queryFn: () => getEventClips(slug), staleTime: 5 * 60_000 });
  const [open, setOpen] = useState<ChannelClip | null>(null);
  const [now] = useState(Date.now);
  if (clips.error || clips.data?.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <SectionLabel>{t("Top clips")}</SectionLabel>
      <MediaGrid>
        {clips.data
          ? clips.data.map((clip) => (
              <MediaCard
                key={clip.id}
                onClick={() => setOpen(clip)}
                previewUrl={clip.sourceUrl}
                thumbnailUrl={clip.thumbnailUrl}
                duration={clip.durationSeconds}
                title={clip.title}
                meta={[
                  clip.channel ?? null,
                  t("{count} views", { count: formatViewers(clip.views) }),
                  clip.createdAt ? formatAgo(clip.createdAt, now) : null,
                ]}
              />
            ))
          : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-video rounded-xl" />)}
      </MediaGrid>
      {open && <ClipModal clip={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
