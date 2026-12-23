import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Volume2, VolumeX } from "lucide-react";
import { Play } from "@/components/animate-ui/icons/play";
import { Users } from "@/components/animate-ui/icons/users";
import { Link, useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Skeleton } from "@/components/Skeleton";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatUptime, formatViewers } from "@/lib/format";
import type { StreamCard } from "@/kick/types";
import { getFeaturedLivestreams } from "@/kick/unofficial/featured";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { usePartnerStreams } from "@/features/partners/usePartnerStreams";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { useSettings } from "@/features/settings/settings";
import { LivePreview } from "./LivePreview";
import { PlatformTriangle } from "@/components/PlatformMark";
import { SHOT_ATTR } from "@/app/side/sideMotion";
import { useSideTheme } from "@/app/side/sideTheme";
import { t } from "@/i18n";

const HERO_COUNT = 6;
const ROTATE_MS = 10_000;
/** Let the thumbnail settle before starting video, so quick rotations don't spin up streams. */
const PREVIEW_DELAY_MS = 1_200;

/**
 * What the top of Home shows: the live SideKick Partners, most watched first, then Kick's featured streams in the language picked
 * there. `pending` until it is known which partners are live, so that they don't push out a stream already on screen.
 */
export function useSpotlightStreams(): { streams: StreamCard[]; pending: boolean } {
  const language = useSettings((s) => s.featuredLanguage);
  const partners = usePartnerStreams();
  const featured = useQuery({
    queryKey: ["featured", language],
    queryFn: () => getFeaturedLivestreams(language),
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
    placeholderData: (previous) => previous,
  });
  if (!partners.streams && !partners.error) return { streams: [], pending: true };
  const first = partners.streams ?? [];
  const taken = new Set(first.map((s) => s.slug.toLowerCase()));
  const streams = [...first, ...(featured.data ?? []).filter((s) => !taken.has(s.slug.toLowerCase()))];
  return { streams, pending: streams.length === 0 && featured.isPending };
}

/**
 * The top of Home: live partners and Kick's featured streams as a big rotating spotlight with a
 * muted live preview, and the next ones beside it. Hovering pauses rotation.
 */
export function Hero() {
  const { streams: all, pending } = useSpotlightStreams();
  const streams = all.slice(0, HERO_COUNT);
  // By slug: a refresh can reorder the list, and the stream on screen stays.
  const [picked, setPicked] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const index = Math.max(
    0,
    streams.findIndex((s) => s.slug === picked),
  );
  const current = streams[index];
  const currentSlug = current?.slug;
  const nextSlug = streams[(index + 1) % streams.length]?.slug;

  useEffect(() => {
    if (paused || !nextSlug || nextSlug === currentSlug) return;
    const timer = setTimeout(() => setPicked(nextSlug), ROTATE_MS);
    return () => clearTimeout(timer);
  }, [currentSlug, nextSlug, paused]);

  if (!current) {
    if (!pending) return null;
    return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Skeleton className="aspect-[16/8] w-full rounded-2xl" />
        <div className="hidden flex-col gap-2 lg:flex">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[72px] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={t("Featured")}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <Spotlight key={current.slug} stream={current} />
      {/* The list shares the spotlight's height, whatever the window's width. */}
      <ol className="hidden min-h-0 flex-col gap-2 lg:flex">
        {streams.map((stream, i) => (
          <li key={stream.slug} className="min-h-[72px] flex-1">
            <button
              type="button"
              onClick={() => setPicked(stream.slug)}
              className={cn(
                "group relative flex h-full w-full items-center gap-3 overflow-hidden rounded-xl p-2 text-left ring-1 transition-colors duration-150",
                i === index ? "bg-raised ring-signal-line" : "bg-raised/40 ring-white/[0.04] hover:bg-raised",
              )}
            >
              <span className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-ink">
                {stream.thumbnailUrl && (
                  <img src={stream.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-[0.8125rem] font-semibold", i === index ? "text-signal" : "text-paper")}>
                  {stream.username}
                </span>
                <span className="block truncate text-2xs text-fog">{stream.category?.name ?? stream.title}</span>
                <span className="mt-0.5 flex items-center gap-1 text-2xs text-mist tabular">
                  <span className="size-1.5 rounded-full bg-signal" />
                  {formatViewers(stream.viewers)}
                </span>
              </span>
              {/* Time until it rotates to the next one. */}
              {i === index && !paused && streams.length > 1 && (
                <span
                  key={`${index}`}
                  aria-hidden
                  className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-signal motion-safe:animate-[hero-progress_linear_forwards]"
                  style={{ animationDuration: `${ROTATE_MS}ms` }}
                />
              )}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SpotlightUptime({ startedAt }: { startedAt: string }) {
  const now = useNow();
  const uptime = formatUptime(startedAt, now);
  if (!uptime) return null;
  return <span className="rounded-[5px] bg-black/75 px-2 py-0.5 font-mono text-2xs text-mist">{uptime}</span>;
}

function Spotlight({ stream }: { stream: StreamCard }) {
  const [, navigate] = useLocation();
  const tags = useWebChannel(stream.slug).data?.about.tags ?? [];
  const miniPlaying = usePlayerDock((s) => s.slug !== null);
  const [previewReady, setPreviewReady] = useState(false);
  const [sound, setSound] = useState(false);
  const side = useSideTheme();
  useEffect(() => {
    const timer = setTimeout(() => setPreviewReady(true), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      role="link"
      tabIndex={0}
      {...{ [SHOT_ATTR]: stream.slug }}
      onClick={() => navigate(`/c/${stream.slug}`)}
      onKeyDown={(e) => e.key === "Enter" && navigate(`/c/${stream.slug}`)}
      className={cn(
        "group relative aspect-[16/8] max-h-[680px] min-h-[300px] w-full cursor-pointer overflow-hidden rounded-2xl bg-raised ring-1 ring-white/[0.06] motion-safe:animate-[fade-in_400ms_ease-out]",
        // As tall as the list beside it when that is the taller one.
        side && "self-stretch",
      )}
    >
      {stream.thumbnailUrl && (
        <img
          src={stream.thumbnailUrl}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.02]"
        />
      )}
      {/* A stream already playing (mini player) keeps the CPU; no second video then. */}
      {/* Sharp, since it is big, and muted until the viewer turns the sound on. */}
      {previewReady && !miniPlaying && <LivePreview slug={stream.slug} minHeight={480} maxHeight={720} volume={sound ? 0.6 : 0} />}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/10" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/60 via-transparent to-transparent" />

      <div className="absolute top-4 left-4 flex items-center gap-2">
        {!side && (
          <span className="rounded-[5px] bg-signal px-2 py-0.5 text-2xs font-bold tracking-[0.06em] text-signal-ink">{t("LIVE")}</span>
        )}
        <span
          className={cn(
            "flex items-center gap-1 bg-black/75 px-2 py-0.5 text-2xs font-semibold text-paper tabular",
            side ? "gap-1.5 rounded-full bg-[#0e0c13] px-2.5 py-1 text-xs" : "rounded-[5px]",
          )}
        >
          {side ? <PlatformTriangle twitch={false} className="size-3" /> : <Users animateOnHover animateOnTap className="size-3" />}
          {formatViewers(stream.viewers)}
        </span>
        {stream.startedAt && <SpotlightUptime startedAt={stream.startedAt} />}
        {stream.mature && <span className="rounded-[5px] bg-black/75 px-2 py-0.5 text-2xs font-bold text-alert">18+</span>}
      </div>
      {previewReady && !miniPlaying && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSound(!sound);
          }}
          aria-label={sound ? t("Mute the preview") : t("Unmute the preview")}
          aria-pressed={sound}
          title={sound ? t("Mute") : t("Unmute")}
          className="absolute top-3.5 right-4 grid size-8 place-items-center rounded-full bg-black/75 text-paper transition-colors duration-150 hover:bg-black/90"
        >
          {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
        </button>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 p-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <Avatar src={stream.avatarUrl} name={stream.username} size={44} live />
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-semibold tracking-[-0.01em] text-paper">{stream.username}</p>
              {stream.category && (
                <Link
                  href={stream.category.slug ? `/category/${stream.category.slug}` : "/browse"}
                  onClick={(e) => e.stopPropagation()}
                  className="text-xs font-medium text-signal hover:underline"
                >
                  {stream.category.name}
                </Link>
              )}
            </div>
          </div>
          <p className="mt-3 line-clamp-2 max-w-3xl text-[0.9375rem] leading-snug font-medium text-paper/95">{stream.title}</p>
          {tags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {tags.slice(0, 5).map((tag) => (
                <span key={tag} className="rounded-full bg-black/60 px-2 py-0.5 text-2xs font-medium text-paper/90 ring-1 ring-white/10">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-2 rounded-xl bg-signal px-4 py-2.5 text-[0.8125rem] font-bold text-signal-ink shadow-[var(--shadow-glow)] transition-[background-color,transform,translate,scale] duration-150 group-hover:bg-signal-hover group-active:scale-[0.98]">
          <Play animateOnHover animateOnTap className="size-4 fill-current" />
          {t("Watch now")}
        </span>
      </div>
    </div>
  );
}
