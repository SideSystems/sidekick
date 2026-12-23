import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { Lock } from "@/components/animate-ui/icons/lock";
import { useKickSession } from "@/features/auth/kickSession";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { Button } from "@/components/Button";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import type { ChannelClip, ChannelVideo, ClipSort } from "@/kick/unofficial/channelMedia";
import type { RecentCategory } from "@/kick/unofficial/webChannel";
import { useUi } from "@/app/ui";
import { HoverPreview, hoverPreviewDelayMs } from "@/features/player/HoverPreview";
import { ClipModal } from "./ClipModal";
import { ChannelAbout } from "./ChannelAbout";
import { ChannelPanels } from "./ChannelPanels";
import { OfflineHome } from "./OfflineChannel";
import { useChannelClips, useChannelVideos } from "./channelMediaQueries";
import { useRecordingMenu } from "./recordingMenu";
import { WatchedBar } from "./recordingParts";
import { ClipRangePicker, type DateRange } from "./ClipRangePicker";
import { useSession } from "@/features/auth/session";
import { useWebChannel } from "./useWebChannel";
import { useSettled } from "@/hooks/useSettled";
import { getLanguage, t } from "@/i18n";
import { channelHref, isKickKey } from "@/lib/channelKey";

type Tab = "about" | "videos" | "clips";
const TABS: { id: Tab; label: string }[] = [
  { id: "about", label: "Home" },
  { id: "videos", label: "Videos" },
  { id: "clips", label: "Clips" },
];
/** Hovering this long starts a clip's preview; passing over cards doesn't. */
const PREVIEW_DELAY_MS = hoverPreviewDelayMs();

/** Last tab per channel for this session, so coming back from a video lands where you were. */
const lastTab = new Map<string, Tab>();

/**
 * Under the stream (or the offline banner): Home (bio, panels, recent categories), Videos and Clips.
 * A Twitch channel (by its key) has a Home only while offline, for its latest recording; live it opens on Videos.
 */
export function ChannelMedia({ slug, name, offline = false }: { slug: string; name: string; offline?: boolean }) {
  const home = offline || isKickKey(slug);
  // Home (bio) first on Kick: the lists of videos and clips load only when opened, which spares Kick's rate limit.
  const [chosen, setTab] = useState<Tab | undefined>(() => lastTab.get(slug));
  const tab = chosen === "about" && !home ? "videos" : (chosen ?? (home ? "about" : "videos"));
  const [clip, setClip] = useState<ChannelClip | null>(null);
  const select = (next: Tab) => {
    lastTab.set(slug, next);
    setTab(next);
  };

  return (
    <div className="flex flex-col gap-6">
      <div
        role="tablist"
        aria-label={t("{name} sections", { name: name })}
        className="flex gap-1 border-b border-seam [[data-bp]_&]:gap-3 [[data-bp]_&]:border-b-0 [[data-bp]_&]:p-1"
      >
        {TABS.filter((item) => item.id !== "about" || home).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => select(item.id)}
            className={cn(
              "relative -mb-px px-3 pt-1 pb-2.5 text-[0.8125rem] font-medium transition-colors duration-150",
              "[[data-bp]_&]:mb-0 [[data-bp]_&]:rounded-full [[data-bp]_&]:px-6 [[data-bp]_&]:py-2.5 [[data-bp]_&]:text-base [[data-bp]_&]:font-bold",
              tab === item.id ? "text-paper [[data-bp]_&]:bg-raised" : "text-fog hover:text-mist",
            )}
          >
            {t(item.label)}
            <span
              className={cn(
                "absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-signal transition-opacity duration-150 [[data-bp]_&]:hidden",
                tab === item.id ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
        ))}
      </div>
      <div
        key={tab}
        role="tabpanel"
        className="motion-safe:animate-[page-in_150ms_var(--ease-out-quick)] [[data-bp]_&]:-m-3 [[data-bp]_&]:p-3"
      >
        {tab === "about" && (
          <div className="flex flex-col gap-8">
            {offline ? (
              <OfflineHome slug={slug} name={name} onAllVideos={() => select("videos")} fallback={<Videos slug={slug} name={name} />} />
            ) : (
              <ChannelAbout slug={slug} name={name} />
            )}
            {isKickKey(slug) && <ChannelPanels slug={slug} />}
            <RecentCategories slug={slug} />
          </div>
        )}
        {tab === "videos" && <Videos slug={slug} name={name} />}
        {tab === "clips" && <Clips slug={slug} name={name} onOpenClip={setClip} />}
      </div>
      {clip && <ClipModal clip={clip} name={name} slug={slug} onClose={() => setClip(null)} />}
    </div>
  );
}

export function MediaGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-4 gap-y-6 [[data-bp]_&]:grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] [[data-bp]_&]:gap-x-6 [[data-bp]_&]:gap-y-9">
      {children}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-[0.8125rem] text-fog">{children}</p>;
}

function CardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      <Skeleton className="aspect-video w-full rounded-xl" />
      <Skeleton className="h-3.5 w-4/5" />
      <Skeleton className="h-3 w-2/5" />
    </div>
  );
}

function GridSkeleton() {
  return (
    <MediaGrid>
      {Array.from({ length: 6 }, (_, i) => (
        <CardSkeleton key={i} />
      ))}
    </MediaGrid>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[0.9375rem] font-semibold tracking-[-0.01em] text-paper [[data-bp]_&]:font-display [[data-bp]_&]:text-2xl">
        {t(title)}
      </h2>
      {children}
    </section>
  );
}

/** The channel's recently streamed categories, under its bio and panels. */
function RecentCategories({ slug }: { slug: string }) {
  const categories = useWebChannel(slug).data?.about.recentCategories ?? [];
  if (categories.length === 0) return null;
  return (
    <Section title="Recently streamed categories">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
        {categories.map((category) => (
          <CategoryCard key={category.slug} category={category} />
        ))}
      </div>
    </Section>
  );
}

function CategoryCard({ category }: { category: RecentCategory }) {
  return (
    <Link href={`/category/${category.slug}`} title={category.name} className="group flex min-w-0 flex-col gap-2 text-left">
      <div className="bp-thumb relative aspect-[3/4] overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-[transform,translate,scale,box-shadow] duration-150 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)]">
        {category.imageUrl && (
          <img src={category.imageUrl} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
        )}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper tabular">
          <span className="size-1.5 rounded-full bg-signal" />
          {formatViewers(category.viewers)}
        </span>
      </div>
      <p className="truncate text-xs font-medium text-mist transition-colors duration-150 bp-title group-hover:text-signal">
        {category.name}
      </p>
    </Link>
  );
}

function VideoCard({ slug, video, now }: { slug: string; video: ChannelVideo; now: number }) {
  const signedIn = useKickSession((s) => s.status === "connected");
  const me = useChannelMe(slug);
  // Undefined while /me loads: no lock flashes over a sub's videos.
  const subAccess = signedIn ? me.data?.subAccess : false;
  // Twitch plays no sub-only recording here (the sign-in has no token for it), so it is locked for everyone.
  const locked = video.subOnly && (!isKickKey(slug) || subAccess === false);
  const { onContextMenu, menu } = useRecordingMenu(slug, video, locked);
  return (
    <>
      <MediaCard
        href={`${channelHref(slug)}/videos/${video.id}`}
        onContextMenu={onContextMenu}
        subOnly={video.subOnly}
        locked={locked}
        thumbnailUrl={video.thumbnailUrl}
        fallbackThumbnailUrl={video.fallbackThumbnailUrl}
        duration={video.durationSeconds}
        progress={<WatchedBar slug={slug} video={video} />}
        title={video.title}
        meta={[
          video.startedAt ? formatAgo(video.startedAt, now) : null,
          t("{count} views", { count: formatViewers(video.views) }),
          video.category,
        ]}
      />
      {menu}
    </>
  );
}

function ClipCard({ clip, now, onOpen }: { clip: ChannelClip; now: number; onOpen(clip: ChannelClip): void }) {
  return (
    <MediaCard
      onClick={() => onOpen(clip)}
      previewUrl={clip.sourceUrl}
      thumbnailUrl={clip.thumbnailUrl}
      duration={clip.durationSeconds}
      title={clip.title}
      meta={[t("{count} views", { count: formatViewers(clip.views) }), clip.creator && `by ${clip.creator}`]}
      detail={
        clip.createdAt
          ? `${new Date(clip.createdAt).toLocaleString(getLanguage(), { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })} · ${formatAgo(clip.createdAt, now)}`
          : null
      }
    />
  );
}

function Videos({ slug, name }: { slug: string; name: string }) {
  const videos = useChannelVideos(slug, useSettled(slug));
  const [now] = useState(Date.now);
  if (videos.isPending) return <GridSkeleton />;
  if (videos.error)
    return (
      <Empty>
        {t("Videos couldn't load.")} {describeError(videos.error)}
      </Empty>
    );
  if (videos.data.length === 0)
    return (
      <Empty>
        {name} {t("has no past broadcasts.")}
      </Empty>
    );
  return (
    <MediaGrid>
      {videos.data.map((video) => (
        <VideoCard key={video.id} slug={slug} video={video} now={now} />
      ))}
    </MediaGrid>
  );
}

/** A filtered list keeps loading pages until it has this many clips to show… */
const FILTER_FILL = 12;
/** …or has gone through this many pages; "Search further" allows as many again. */
const FILTER_SCAN_PAGES = 15;

const chip = (on: boolean) =>
  cn(
    "h-7 rounded-full px-3 text-xs font-medium transition-colors duration-150",
    on ? "bg-signal-soft text-signal" : "bg-raised text-mist hover:bg-hover hover:text-paper",
  );

function Clips({ slug, name, onOpenClip }: { slug: string; name: string; onOpenClip(clip: ChannelClip): void }) {
  const [sort, setSort] = useState<ClipSort>("view");
  const [mine, setMine] = useState(false);
  const [creator, setCreator] = useState("");
  /** Clips from a day or period only; null = any time. */
  const [range, setRange] = useState<DateRange | null>(null);
  const [oldest, setOldest] = useState(false);
  const kick = isKickKey(slug);
  // The Kick account's name: no use for finding one's own Twitch clips.
  const me = useSession((s) => (kick ? (s.user?.name ?? null) : null));
  const clips = useChannelClips(slug, sort, range, oldest, useSettled(slug));
  const [now] = useState(Date.now);
  const all = clips.data?.pages.flatMap((p) => p.clips) ?? [];
  // Kick's clip lists can't be filtered by who clipped, so the pages are searched here.
  const wanted = mine && me ? me.toLowerCase() : creator.trim().toLowerCase();
  const filtering = wanted !== "";
  const shown = filtering
    ? all.filter((c) => {
        const by = c.creator?.toLowerCase() ?? "";
        return mine ? by === wanted : by.includes(wanted);
      })
    : all;
  const pages = clips.data?.pages.length ?? 0;
  const [scanLimit, setScanLimit] = useState(FILTER_SCAN_PAGES);
  const scanning = filtering && shown.length < FILTER_FILL && clips.hasNextPage && pages < scanLimit;
  const { fetchNextPage, isFetchingNextPage } = clips;
  useEffect(() => {
    if (scanning && !isFetchingNextPage) void fetchNextPage();
  }, [scanning, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-1.5">
        {(["view", "date"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={!range && sort === value}
            onClick={() => {
              setSort(value);
              setRange(null);
            }}
            className={chip(!range && sort === value)}
          >
            {value === "view" ? t("Most viewed") : t("Newest")}
          </button>
        ))}
        {/* Twitch lists clips by period only, not between dates. */}
        {kick && <ClipRangePicker value={range} now={now} onChange={setRange} chipClass={chip} />}
        {range &&
          ([false, true] as const).map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={oldest === value}
              onClick={() => setOldest(value)}
              className={chip(oldest === value)}
            >
              {value ? t("From the start") : t("From the end")}
            </button>
          ))}
        <span aria-hidden className="mx-1 h-4 w-px bg-seam" />
        {me && (
          <button type="button" aria-pressed={mine} onClick={() => setMine((m) => !m)} className={chip(mine)}>
            {t("Clipped by me")}
          </button>
        )}
        {!mine && (
          <input
            type="search"
            value={creator}
            onChange={(e) => setCreator(e.target.value)}
            placeholder={t("Clipped by…")}
            aria-label={t("Filter clips by who clipped them")}
            className="h-7 w-40 rounded-full bg-raised px-3 text-xs text-paper placeholder:text-fog focus:ring-1 focus:ring-signal-line focus:outline-none"
          />
        )}
        {filtering && (
          <span className="ml-auto text-2xs text-fog" aria-live="polite">
            {scanning || isFetchingNextPage
              ? t("Searching {count} clips…", { count: all.length })
              : t("{v1} of {v2} clips", { v1: shown.length, v2: all.length })}
          </span>
        )}
      </div>
      {clips.isPending ? (
        <GridSkeleton />
      ) : clips.error && all.length === 0 ? (
        <Empty>
          {t("Clips couldn't load.")} {describeError(clips.error)}
        </Empty>
      ) : all.length === 0 && range ? (
        <Empty>{t("No clips from that time.")}</Empty>
      ) : all.length === 0 ? (
        <Empty>
          {t("No one has clipped")} {name} {t("yet.")}
        </Empty>
      ) : (
        <>
          {shown.length > 0 ? (
            <MediaGrid>
              {shown.map((clip) => (
                <ClipCard key={clip.id} clip={clip} now={now} onOpen={onOpenClip} />
              ))}
            </MediaGrid>
          ) : (
            !scanning && <Empty>{t("No clips by that person among the ones searched.")}</Empty>
          )}
          {clips.hasNextPage && !scanning && (
            <Button
              className="self-center"
              onClick={() => {
                if (filtering) setScanLimit(pages + FILTER_SCAN_PAGES);
                void fetchNextPage();
              }}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage ? t("Loading…") : filtering ? t("Search further") : t("Show more clips")}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

type CardProps = {
  /** Plays muted in the thumbnail while hovered. */
  previewUrl?: string;
  thumbnailUrl: string | null;
  fallbackThumbnailUrl?: string | null;
  duration: number;
  title: string;
  meta: (string | null)[];
  /** A second meta line (a clip's date). */
  detail?: string | null;
  /** Marked "Subscribers only"; `locked` also covers the thumbnail with a lock (the viewer isn't a sub). */
  subOnly?: boolean;
  locked?: boolean;
  /** How far the viewer got (WatchedBar), over the thumbnail. */
  progress?: ReactNode;
  onContextMenu?(event: MouseEvent): void;
} & ({ href: string; onClick?: never } | { onClick(): void; href?: never });

/** Thumbnail card for a video or clip; same hover language as the live cards. */
export function MediaCard({
  previewUrl,
  thumbnailUrl,
  fallbackThumbnailUrl = null,
  duration,
  title,
  meta,
  detail,
  subOnly = false,
  locked = false,
  progress,
  onContextMenu,
  href,
  onClick,
}: CardProps) {
  const [failures, setFailures] = useState(0);
  const preview = useHoverPreview(previewUrl);
  const thumbnail = [thumbnailUrl, fallbackThumbnailUrl].filter((u): u is string => u !== null && u !== "")[failures] ?? null;
  const body = (
    <>
      <div className="bp-thumb relative aspect-video overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-[transform,translate,scale,box-shadow] duration-150 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)]">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailures((n) => n + 1)}
            className={cn(
              "size-full object-cover transition-transform duration-300 ease-out-quick group-hover:scale-[1.03]",
              locked && "blur-[2px] brightness-50 grayscale",
            )}
          />
        ) : (
          <div className="size-full bg-gradient-to-br from-raised to-ink" />
        )}
        {preview.active && previewUrl && <HoverPreview src={previewUrl} />}
        {locked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/30 text-paper">
            <span className="flex size-10 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/15">
              <Lock animateOnHover animateOnTap className="size-5" />
            </span>
            <span className="text-2xs font-semibold drop-shadow">{t("Subscribe to unlock")}</span>
          </div>
        )}
        {subOnly && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-[4px] bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-amber">
            <Lock className="size-3" />
            {t("Subscribers only")}
          </span>
        )}
        {duration > 0 && (
          <span className="absolute right-2 bottom-2 rounded-[4px] bg-black/75 px-1.5 py-0.5 font-mono text-2xs text-paper tabular">
            {formatDuration(duration)}
          </span>
        )}
        {progress}
      </div>
      <div className="mt-2.5 min-w-0 text-left">
        <p
          className="line-clamp-2 text-[0.8125rem] leading-snug font-semibold text-paper transition-colors duration-150 bp-title group-hover:text-signal"
          title={title}
        >
          {t(title)}
        </p>
        <p className="mt-1 truncate text-xs text-fog">{meta.filter(Boolean).join(" · ")}</p>
        {detail && <p className="mt-0.5 truncate text-xs text-fog">{detail}</p>}
      </div>
    </>
  );
  const className = "group flex min-w-0 flex-col rounded-xl bp-card outline-offset-4";
  // Not a sub: nothing to open, the card only shows what's there.
  if (locked)
    return (
      <div aria-disabled onContextMenu={onContextMenu} className={cn(className.replace("group ", ""), "cursor-not-allowed")}>
        {body}
      </div>
    );
  return href ? (
    <Link href={href} onContextMenu={onContextMenu} {...preview.focusHandlers} className={className}>
      {body}
    </Link>
  ) : (
    <button
      type="button"
      onClick={() => {
        preview.handlers.onPointerLeave(); // The clip opens over the page; stop the preview under it.
        onClick?.();
      }}
      onPointerEnter={preview.handlers.onPointerEnter}
      onPointerLeave={preview.handlers.onPointerLeave}
      {...preview.focusHandlers}
      className={className}
    >
      {body}
    </button>
  );
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Hover state for a card's preview, after a short delay; off with reduced motion. */
function useHoverPreview(previewUrl: string | undefined) {
  const [active, setActive] = useState(false);
  const bigPicture = useUi((s) => s.bigPicture);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const handlers = {
    onPointerEnter: () => {
      if (!previewUrl || reducedMotion.matches) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setActive(true), PREVIEW_DELAY_MS);
    },
    onPointerLeave: () => {
      clearTimeout(timer.current);
      setActive(false);
    },
  };
  // Big Picture: the keyboard focus on a card starts its preview just as the pointer does.
  const focusHandlers = bigPicture ? { onFocus: handlers.onPointerEnter, onBlur: handlers.onPointerLeave } : {};
  return { active, handlers, focusHandlers };
}
