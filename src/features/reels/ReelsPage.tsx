import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import Hls, { ErrorTypes, Events } from "hls.js";
import { AppWindow, Bookmark, Check, ChevronDown, ChevronUp, Ellipsis, MonitorPlay, Play, RotateCw } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LanguageFlag } from "@/components/LanguageFlag";
import { Select } from "@/components/Select";
import { Skeleton } from "@/components/Skeleton";
import { getCategories } from "@/kick/unofficial/categories";
import { defaultFeaturedLanguage, FEATURED_LANGUAGES } from "@/kick/unofficial/featured";
import { useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { useClipSource } from "@/features/channel/ClipModal";
import { VolumeControl, type OwnVolume } from "@/features/player/PlayerControls";
import { isMp4 } from "@/features/player/vodSource";
import { closeMiniPlayer } from "@/features/player/miniPlayer";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { useSettings } from "@/features/settings/settings";
import { openInTab } from "@/features/tabs/tabs";
import { channelHref, keyOf } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { t } from "@/i18n";
import { loadReelsState, markSeen, saveReel, savedReels, unsaveReel, useIsSaved, wasSeen } from "./reelsStore";
import { ClipMenu, FolderPicker, MENU_WIDTH, SavedView } from "./SavedReels";
import { createSource, reelChannelSlug, type CategoryFilter, type FeedKind, type Reel, type ReelSource } from "./reelsFeed";

/** The reels' own sound, kept while the app runs: it starts from the player's and never changes the streams'. */
let rememberedSound: { volume: number; muted: boolean } | null = null;

/** The feed shown last, and where the viewer left each one (the clip and the second in it), so coming back goes on from there. */
let lastKind: FeedKind = "following";
const resume: Partial<Record<FeedKind, { clipId: string; time: number }>> = {};

const resumeIndex = (kind: FeedKind, reels: readonly Reel[]) => {
  const at = resume[kind];
  return at
    ? Math.max(
        0,
        reels.findIndex((r) => r.clip.id === at.clipId),
      )
    : 0;
};

/** The feeds' sources, by query: React Query keeps the pages, the source knows where the next one starts. */
const sources = new Map<string, ReelSource>();

/** Clips start loading the next page this many reels before the end. */
const LOAD_AHEAD = 3;

const FEEDS: { kind: FeedKind; label: string; hint: string }[] = [
  { kind: "following", label: "Following", hint: "Clips from the channels you follow, the ones you watch most first" },
  { kind: "local", label: "CZ & SK", hint: "Clips from Czech and Slovak channels live now that you don't follow" },
  { kind: "world", label: "World", hint: "This week's most viewed clips on all of Kick" },
  {
    kind: "category",
    label: "Category",
    hint: "This month's most viewed clips of a category, from streamers speaking the language you pick",
  },
  { kind: "saved", label: "Saved clips", hint: "The clips you saved" },
];

/** The category feed's last choice, kept while the app runs. */
let lastFilter: CategoryFilter | null = null;

/** Clips without a language come from streamers who speak it; "All" takes Kick's own list of the category's clips. */
// A function: "All" is translated when the list is shown, after the app's language is set.
const languageOptions = () => [
  { value: "", label: <OptionLabel picture={<LanguageFlag code={null} />}>{t("All")}</OptionLabel>, text: t("All") },
  ...FEATURED_LANGUAGES.map((l) => ({
    value: l.code as string,
    label: <OptionLabel picture={<LanguageFlag code={l.code} />}>{l.label}</OptionLabel>,
    text: l.label,
  })),
];

/** A picture before an option's name, in the list and on the closed select alike. */
function OptionLabel({ picture, children }: { picture: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {picture}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** The category and language to show, from the categories most watched now; the first of them until one is picked. */
function CategoryPicker({ filter, onChange }: { filter: CategoryFilter | null; onChange(filter: CategoryFilter): void }) {
  const categories = useQuery({ queryKey: ["reels-categories"], queryFn: () => getCategories(1), staleTime: 10 * 60_000 });
  const list = useMemo(() => {
    const top = (categories.data?.categories ?? []).map(({ id, slug, name, bannerUrl }) => ({ id, slug, name, bannerUrl }));
    // One picked earlier that isn't among the most watched now stays in the list.
    return filter && !top.some((c) => c.slug === filter.category.slug) ? [filter.category, ...top] : top;
  }, [categories.data, filter]);
  useEffect(() => {
    if (!filter && list[0]) onChange({ category: list[0], language: defaultFeaturedLanguage() });
  }, [filter, list, onChange]);
  if (!filter) return null;
  return (
    <div className="pointer-events-auto flex items-center gap-2">
      <Select
        label={t("Category")}
        value={filter.category.slug}
        options={list.map((c) => ({
          value: c.slug,
          label: (
            <OptionLabel
              picture={
                c.bannerUrl ? (
                  <img src={c.bannerUrl} alt="" draggable={false} className="h-5 w-[15px] shrink-0 rounded-[3px] object-cover" />
                ) : (
                  <span className="h-5 w-[15px] shrink-0 rounded-[3px] bg-raised" />
                )
              }
            >
              {c.name}
            </OptionLabel>
          ),
          text: c.name,
        }))}
        onChange={(slug) => onChange({ ...filter, category: list.find((c) => c.slug === slug)! })}
        className="w-52"
      />
      <Select
        label={t("Language")}
        value={filter.language ?? ""}
        options={languageOptions()}
        onChange={(language) => onChange({ ...filter, language: language || null })}
        className="w-40"
      />
    </div>
  );
}

/** Clips one at a time, scrolled like reels, from one of three endless feeds: the follows, Czech and Slovak channels, all of Kick. */
export function ReelsPage() {
  const [kind, setKind] = useState(lastKind);
  const [filter, setFilter] = useState(lastFilter);
  const pickFilter = useCallback((next: CategoryFilter) => setFilter((lastFilter = next)), []);
  const settingsVolume = useSettings((s) => s.volume);
  const settingsMuted = useSettings((s) => s.muted);
  const [sound, setSound] = useState(() => rememberedSound ?? { volume: settingsVolume, muted: settingsMuted });
  const own: OwnVolume = {
    ...sound,
    set: (volume, muted) => setSound((rememberedSound = { volume, muted })),
  };
  // Two sounds at once otherwise: the stream left for the mini player stops while the reels play.
  // The paused ones panels behind keep are left alone.
  useEffect(() => closeMiniPlayer(), []);
  // Saved and watched clips, for the Saved grid (the feeds wait for them on their own).
  useEffect(() => void loadReelsState(), []);
  const feed = FEEDS.find((f) => f.kind === kind)!;
  // A refresh starts the feed over, without the clips watched since: a new mount with a new source.
  const queryClient = useQueryClient();
  const [generation, setGeneration] = useState(0);
  const refresh = () => {
    queryClient.removeQueries({ queryKey: ["reels", kind] });
    delete resume[kind];
    setGeneration((g) => g + 1);
  };

  return (
    <div className="relative h-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/[0.06]">
      {kind === "saved" ? (
        <SavedView
          feed={(folder, startAt) => <ReelsFeed key={`${folder}:${startAt}`} kind="saved" folder={folder} startAt={startAt} own={own} />}
        />
      ) : kind !== "category" ? (
        <ReelsFeed key={`${kind}:${generation}`} kind={kind} own={own} />
      ) : (
        filter && <ReelsFeed key={`${filter.category.slug}:${filter.language}:${generation}`} kind={kind} filter={filter} own={own} />
      )}

      <div className="pointer-events-none absolute top-0 left-0 flex flex-col gap-2 p-6">
        <div className="flex items-center gap-4">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t("Reels")}</h1>
          <div
            role="tablist"
            aria-label={t("Feed")}
            className="pointer-events-auto flex rounded-lg bg-white/[0.06] p-0.5 ring-1 ring-white/[0.07]"
          >
            {FEEDS.map((f) => (
              <button
                key={f.kind}
                type="button"
                role="tab"
                aria-selected={f.kind === kind}
                onClick={() => setKind((lastKind = f.kind))}
                className={cn(
                  "h-7 rounded-md px-3 text-xs font-semibold transition-colors duration-150",
                  f.kind === kind ? "bg-white/[0.1] text-paper" : "text-fog hover:text-mist",
                )}
              >
                {t(f.label)}
              </button>
            ))}
          </div>
          {kind !== "saved" && (
            <button
              type="button"
              onClick={refresh}
              aria-label={t("Refresh")}
              title={t("New clips, without the ones you've seen")}
              className="group pointer-events-auto flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-fog transition-colors duration-150 hover:bg-white/[0.06] hover:text-paper"
            >
              <RotateCw className="size-3.5 transition-transform duration-300 group-active:rotate-180" />
              {t("Refresh")}
            </button>
          )}
        </div>
        <p className="text-xs text-mist">{t(feed.hint)}</p>
        {kind === "category" && <CategoryPicker filter={filter} onChange={pickFilter} />}
      </div>
    </div>
  );
}

function ReelsFeed({
  kind,
  filter,
  folder = null,
  startAt,
  own,
}: {
  kind: FeedKind;
  filter?: CategoryFilter;
  /** Saved only: the folder whose clips play (null: all saved), and the clip to start from. */
  folder?: string | null;
  startAt?: string;
  own: OwnVolume;
}) {
  const startIndex = (reels: readonly Reel[]) =>
    startAt
      ? Math.max(
          0,
          reels.findIndex((r) => r.clip.id === startAt),
        )
      : resumeIndex(kind, reels);
  const follows = useAllFollows();
  const keys = useMemo(() => follows.map(keyOf), [follows]);
  // The world feed doesn't depend on the follows: a new follow must not start it over.
  const queryKey = useMemo(
    () =>
      [
        "reels",
        kind,
        kind === "world" ? [] : kind === "saved" ? [folder] : kind === "category" ? [filter?.category.slug, filter?.language] : keys,
      ] as const,
    [kind, keys, filter, folder],
  );
  const sourceId = JSON.stringify(queryKey);
  const feed = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam }) => {
      if (pageParam === 0 || !sources.has(sourceId)) {
        // What was saved and watched is read first: the feeds leave out the clips watched before.
        await loadReelsState();
        sources.set(sourceId, await createSource(kind, { follows: keys, filter, skip: wasSeen, saved: () => savedReels(folder) }));
      }
      return sources.get(sourceId)!.next();
    },
    initialPageParam: 0,
    getNextPageParam: (_last, _all, lastParam) => (sources.get(sourceId)?.done ? undefined : lastParam + 1),
    enabled: kind !== "following" || keys.length > 0,
    staleTime: Infinity,
    // The saved list is read again each time it is opened, so clips saved since show up.
    gcTime: kind === "saved" ? 0 : 30 * 60_000,
    refetchOnWindowFocus: false,
  });
  const reels = useMemo(() => feed.data?.pages.flat() ?? [], [feed.data]);
  const [current, setCurrent] = useState(() => startIndex(reels));
  const scroller = useRef<HTMLDivElement>(null);

  // Back where the viewer left off, before the first paint; once, when the feed is there.
  const restored = useRef(false);
  useLayoutEffect(() => {
    const root = scroller.current;
    if (restored.current || !root || reels.length === 0) return;
    restored.current = true;
    const at = startIndex(reels);
    root.scrollTop = at * root.clientHeight;
    setCurrent(at);
  }, [kind, reels]);

  // Endless: the next clips load while a few are still ahead.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = feed;
  useEffect(() => {
    if (reels.length > 0 && current >= reels.length - LOAD_AHEAD && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [current, reels.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // The reel more than half in view is the one that plays.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setCurrent(Number((entry.target as HTMLElement).dataset.reel));
      },
      { root, threshold: 0.6 },
    );
    for (const section of root.querySelectorAll("[data-reel]")) observer.observe(section);
    return () => observer.disconnect();
  }, [reels]);

  const step = (direction: 1 | -1) => scroller.current?.scrollBy({ top: direction * scroller.current.clientHeight, behavior: "smooth" });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        target?.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? "")
      )
        return;
      if (event.key === "ArrowDown" || event.key === "j") step(1);
      else if (event.key === "ArrowUp" || event.key === "k") step(-1);
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const playing = scroller.current?.querySelector<HTMLVideoElement>(`[data-reel="${current}"] video`);
        if (playing) playing.currentTime = Math.max(0, playing.currentTime + (event.key === "ArrowLeft" ? -5 : 5));
      } else if (event.key === "m") own.set(own.muted || own.volume > 0 ? own.volume : 0.5, !own.muted);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const byKey = useMemo(() => new Map(follows.map((f) => [keyOf(f), f])), [follows]);
  const live = useLiveFollows().snapshot.streams;
  const last = current === reels.length - 1;

  return (
    <>
      {/* Native scrolling: the smooth scroller moves in small steps and the snap pulls each one back, so only a hard scroll got through. */}
      <div ref={scroller} data-lenis-prevent className="h-full snap-y snap-mandatory overflow-y-auto [scrollbar-width:none]">
        {reels.map((reel, i) => {
          const channel = byKey.get(reel.channelKey);
          return (
            <ReelItem
              key={reel.clip.id}
              index={i}
              reel={reel}
              kind={kind}
              name={channel?.name ?? reel.name ?? reelChannelSlug(reel)}
              avatarUrl={channel?.avatarUrl ?? reel.avatarUrl ?? null}
              viewers={live.get(reel.channelKey)?.viewers ?? reel.viewers ?? null}
              near={Math.abs(i - current) <= 1}
              active={i === current}
              own={own}
            />
          );
        })}
      </div>

      {reels.length > 0 ? (
        <div className="absolute top-1/2 right-5 flex -translate-y-1/2 flex-col items-center gap-2">
          <RoundButton label={t("Previous clip")} title={`${t("Previous clip")} (↑)`} onClick={() => step(-1)} disabled={current === 0}>
            <ChevronUp className="size-5" />
          </RoundButton>
          <span className="py-1 text-2xs font-medium text-mist tabular">{current + 1}</span>
          <RoundButton label={t("Next clip")} title={`${t("Next clip")} (↓)`} onClick={() => step(1)} disabled={last && !hasNextPage}>
            <ChevronDown className="size-5" />
          </RoundButton>
        </div>
      ) : feed.isPending && feed.fetchStatus !== "idle" ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <Skeleton className="aspect-video w-[min(calc(100%-240px),1000px)] rounded-2xl" />
        </div>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-[0.8125rem] text-fog">
          {feed.isError
            ? t("Couldn't load the clips. Try again in a moment.")
            : kind === "following" && keys.length === 0
              ? t("Follow some channels and their best clips show up here.")
              : kind === "saved"
                ? t("Save clips with the bookmark and they wait for you here.")
                : t("You've seen everything here. Refresh later for new clips.")}
        </div>
      )}
    </>
  );
}

function RoundButton({
  label,
  title,
  onClick,
  disabled,
  children,
}: {
  label: string;
  title?: string;
  onClick(): void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      className="flex size-11 items-center justify-center rounded-full bg-white/[0.08] text-paper ring-1 ring-white/[0.08] backdrop-blur-md transition-colors duration-150 hover:bg-white/[0.14] disabled:opacity-35"
    >
      {children}
    </button>
  );
}

function ReelItem({
  index,
  reel,
  kind,
  name,
  avatarUrl,
  viewers,
  near,
  active,
  own,
}: {
  index: number;
  reel: Reel;
  kind: FeedKind;
  name: string;
  avatarUrl: string | null;
  viewers: number | null;
  /** In view or next to it: its player is ready, the others show only their picture. */
  near: boolean;
  active: boolean;
  own: OwnVolume;
}) {
  const { clip } = reel;
  const saved = useIsSaved(clip.id);
  const [, navigate] = useLocation();
  const [copied, setCopied] = useState(false);
  // The button the folder picker grows out of.
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const closePicker = useCallback(() => setPicker(null), []);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_400);
    return () => clearTimeout(timer);
  }, [copied]);
  const href = channelHref(reel.channelKey);
  const meta = [
    clip.category,
    t("{count} views", { count: formatViewers(clip.views) }),
    clip.createdAt ? formatAgo(clip.createdAt, Date.now()) : null,
    clip.creator && t("clip by {name}", { name: clip.creator }),
  ].filter(Boolean);

  return (
    <section
      data-reel={index}
      aria-label={clip.title}
      className="relative flex h-full snap-start snap-always items-center justify-center overflow-hidden [container-type:size]"
    >
      {clip.thumbnailUrl && (
        <img
          src={clip.thumbnailUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-35 blur-3xl"
        />
      )}
      {/* The bottom margin makes room for the clip's details under it, so the two are centred together. */}
      <div className="relative mb-16 aspect-video w-[min(calc(100cqw-360px),calc((100cqh-200px)*16/9),1280px)]">
        <div className="relative size-full overflow-hidden rounded-2xl bg-black shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)] ring-1 ring-white/[0.08]">
          {near ? (
            <ReelVideo reel={reel} kind={kind} active={active} own={own} />
          ) : (
            clip.thumbnailUrl && <img src={clip.thumbnailUrl} alt="" draggable={false} className="size-full object-cover" />
          )}
          <div className="absolute top-3 right-3 rounded-full bg-black/55 pr-1 backdrop-blur-md">
            <VolumeControl own={own} />
          </div>
        </div>
        {/* Under the clip, not over it: nothing covers the picture. */}
        <div className="absolute inset-x-0 top-full mt-4 flex items-center gap-3 px-1">
          <Link href={href} aria-label={name} className="shrink-0 rounded-full">
            <Avatar src={avatarUrl} name={name} size={40} live={viewers !== null} />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base leading-snug font-semibold text-paper">{clip.title}</p>
            <p className="truncate text-xs text-fog">
              <Link href={href} className="font-semibold text-mist transition-colors hover:text-paper">
                {name}
              </Link>
              {meta.map((part) => ` · ${part}`).join("")}
            </p>
          </div>
          {viewers !== null && (
            <Link
              href={href}
              className="shrink-0 rounded-md bg-alert/90 px-2 py-1 text-2xs font-bold tracking-wide text-white uppercase transition-colors hover:bg-alert"
            >
              {t("Live now · {viewers}", { viewers: formatViewers(viewers) })}
            </Link>
          )}
        </div>
        <div className="absolute bottom-0 left-full ml-5 flex flex-col items-center gap-4">
          {/* Saving asks which folders to put it in; closing that leaves it in Saved only. A saved one comes out again. */}
          <ReelAction
            label={saved ? t("Saved") : t("Save")}
            onClick={(e) => {
              if (saved) return unsaveReel(clip.id);
              saveReel({ ...reel, name, avatarUrl });
              setPicker(e.currentTarget.firstElementChild as HTMLElement);
            }}
            accent
          >
            <Bookmark className={cn("size-5 transition-colors", saved && "fill-signal text-signal")} />
          </ReelAction>
          {picker && <FolderPicker clipId={clip.id} anchor={picker.getBoundingClientRect()} from={picker} onClose={closePicker} />}
          <ReelAction label={t("Channel")} onClick={() => navigate(href)}>
            <MonitorPlay className="size-5" />
          </ReelAction>
          <ReelAction label={t("New panel")} onClick={() => openInTab(href)} accent>
            <AppWindow className="size-5" />
          </ReelAction>
          {/* Link, downloads and folders: the same menu as a clip in Saved. */}
          <ReelAction // The label stays: a changing one would move the buttons above it. The tick says it was copied.
            label={t("More")}
            onClick={(e) => setMenu(e.currentTarget.firstElementChild as HTMLElement)}
          >
            {copied ? <Check className="size-5 text-signal" /> : <Ellipsis className="size-5" />}
          </ReelAction>
          {menu && (
            <ClipMenu
              reel={reel}
              at={{ x: menu.getBoundingClientRect().left - MENU_WIDTH - 16, y: menu.getBoundingClientRect().top - 8 }}
              from={menu}
              onClose={closeMenu}
              onCopied={() => setCopied(true)}
              onFolders={() => {
                if (!saved) saveReel({ ...reel, name, avatarUrl });
                setPicker(menu);
              }}
              onUnsave={saved ? () => unsaveReel(clip.id) : undefined}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function ReelAction({
  label,
  onClick,
  accent,
  children,
}: {
  label: string;
  onClick(event: React.MouseEvent<HTMLButtonElement>): void;
  accent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className="group flex flex-col items-center gap-1.5">
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-full bg-white/[0.08] text-paper ring-1 ring-white/[0.08] backdrop-blur-md transition-colors duration-150 group-hover:bg-white/[0.14]",
          accent && "group-hover:text-signal",
        )}
      >
        {children}
      </span>
      {/* A set width: the column never moves when a label changes or wraps. */}
      <span className="w-16 text-center text-2xs leading-tight font-medium text-mist">{label}</span>
    </button>
  );
}

/** The clip's player: plays (from the start) while its reel is the one in view, with the reels' sound. Click pauses. */
function ReelVideo({ reel, kind, active, own }: { reel: Reel; kind: FeedKind; active: boolean; own: OwnVolume }) {
  const { src } = useClipSource(reel.clip);
  const video = useRef<HTMLVideoElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  // The second it was left at, when this is the clip the viewer comes back to.
  const [startAt] = useState(() => (resume[kind]?.clipId === reel.clip.id ? resume[kind].time : 0));

  useEffect(() => {
    const element = video.current;
    if (!element || !src) return;
    if (isMp4(src)) {
      element.src = src;
      if (startAt > 0) element.currentTime = startAt;
      return () => {
        element.removeAttribute("src");
        element.load();
      };
    }
    const hls = new Hls({ enableWorker: true, maxBufferLength: 20, ...(startAt > 0 && { startPosition: startAt }) });
    let recoveries = 0;
    hls.on(Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      if (data.type === ErrorTypes.MEDIA_ERROR && recoveries++ < 2) hls.recoverMediaError();
      else setFailed(true);
    });
    hls.loadSource(src);
    hls.attachMedia(element);
    return () => hls.destroy();
  }, [src, startAt]);

  const silenced = usePlaybackStats((s) => s.silenced);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.volume = own.volume;
    element.muted = own.muted || silenced;
  }, [own.volume, own.muted, silenced]);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (active) {
      setPaused(false);
      void element.play().catch(() => undefined);
    } else {
      element.pause();
      element.currentTime = 0;
    }
  }, [active, src]);

  return (
    <>
      <video
        ref={video}
        loop
        playsInline
        poster={reel.clip.thumbnailUrl ?? undefined}
        onTimeUpdate={(e) => {
          const { currentTime, duration } = e.currentTarget;
          if (progress.current && duration) progress.current.style.width = `${(currentTime / duration) * 100}%`;
          // Past the first moment only: a clip that starts and stops at once while the feed scrolls back must not take the place.
          if (active && currentTime > 0.5) resume[kind] = { clipId: reel.clip.id, time: currentTime };
          // Watched for a moment: the feeds leave it out from their next refresh on.
          if (active && currentTime > 3) markSeen(reel.clip.id);
        }}
        onClick={(e) => {
          const element = e.currentTarget;
          if (element.paused) void element.play().catch(() => undefined);
          else element.pause();
          setPaused(element.paused);
        }}
        className="size-full cursor-pointer object-cover"
      />
      {paused && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-black/60 backdrop-blur-sm">
            <Play className="size-7 fill-current text-paper" />
          </span>
        </span>
      )}
      {failed && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/70 text-[0.8125rem] text-mist">
          {t("This clip won't play.")}
        </span>
      )}
      <SeekBar video={video} progress={progress} />
    </>
  );
}

/** The clip's timeline along the bottom edge: thicker under the pointer; a click or a drag moves the clip there. */
function SeekBar({
  video,
  progress,
}: {
  video: React.RefObject<HTMLVideoElement | null>;
  progress: React.RefObject<HTMLDivElement | null>;
}) {
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  // Measured on the track, which sits inside the clip's rounded edge (the handle would be cut off on the very edge).
  const at = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = (track.current ?? event.currentTarget).getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    return { fraction, x: event.clientX - box.left };
  };
  const seek = (event: React.PointerEvent<HTMLDivElement>) => {
    const element = video.current;
    if (!element?.duration) return;
    const { fraction } = at(event);
    element.currentTime = fraction * element.duration;
    // The bar follows the pointer at once; the video's own time updates come a few times a second, and later while it seeks.
    if (progress.current) progress.current.style.width = `${fraction * 100}%`;
  };
  return (
    <div
      role="slider"
      aria-label={t("Seek")}
      aria-valuemin={0}
      aria-valuemax={Math.round(video.current?.duration || 0)}
      aria-valuenow={Math.round(video.current?.currentTime ?? 0)}
      tabIndex={-1}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        seek(event);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event);
        const { fraction, x } = at(event);
        setHover({ x, time: fraction * (video.current?.duration || 0) });
      }}
      onPointerLeave={() => setHover(null)}
      className="group/seek absolute inset-x-0 bottom-0 z-10 flex h-9 cursor-pointer touch-none items-end px-4 pb-3"
    >
      <div
        ref={track}
        className={cn(
          "relative h-1 w-full rounded-full bg-white/25 transition-[height] duration-150 group-hover/seek:h-1.5",
          dragging && "h-1.5",
        )}
      >
        <div ref={progress} className="relative h-full w-0 rounded-full bg-signal">
          {/* The handle at the playhead: shown under the pointer and while dragging. */}
          <span
            className={cn(
              "absolute top-1/2 right-0 size-3.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-signal shadow-[0_0_0_3px_rgb(0_0_0/0.35)] transition-transform duration-150",
              dragging ? "scale-110" : "scale-0 group-hover/seek:scale-100",
            )}
          />
        </div>
      </div>
      {hover && (
        <span
          className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 text-2xs font-medium text-paper tabular"
          style={{ left: `calc(1rem + ${hover.x}px)` }}
        >
          {formatDuration(hover.time)}
        </span>
      )}
    </div>
  );
}
