import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { KickMark, PlatformMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { useTwitchSession } from "@/platforms/twitch/session";
import { channelHref, keyOf } from "@/lib/channelKey";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { ChannelBubble, dropChannel, dropTargetAt, useChannelDrag, type DraggedChannel } from "@/features/multistream/channelDrag";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronUp, EyeOff, Gamepad2, House, LayoutGrid, Link as LinkIcon, PanelLeftClose, PanelLeftOpen, Ticket } from "lucide-react";
import { SideKickLogo } from "@/components/SideKickLogo";
import { useSession } from "@/features/auth/session";
import { AccountMenu } from "./AccountMenu";
import { useTsushimaArt } from "./TsushimaScene";
import { useMetroArt } from "./MetroScene";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { dismissMultiHint, startMultiHint, useMultiHint } from "@/features/multistream/multiHint";
import { Clapperboard } from "@/components/animate-ui/icons/clapperboard";
import { Compass } from "@/components/animate-ui/icons/compass";
import { Heart } from "@/components/animate-ui/icons/heart";
import { Settings } from "@/components/animate-ui/icons/settings";
import { Star } from "@/components/animate-ui/icons/star";
import { Link, useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { copyLink } from "@/components/CopiedBubble";
import { ContextMenu } from "@/components/ContextMenu";
import { formatUptime, formatViewers } from "@/lib/format";
import { cn } from "@/lib/cn";
import { setFavoriteOrder, toggleFavorite, useFavorites } from "@/features/library/favorites";
import { applySubsetOrder, railSections } from "@/features/library/favoritesOrder";
import { useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { FollowSyncRail } from "@/features/library/FollowSyncNotice";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { pageUrlFor } from "./crumbs";
import { useHotkeyHint, type HotkeyId } from "./hotkeys";
import { openSettings, useSettingsDialog } from "./ui";
import { useHoleClip } from "@/features/player/videoHole";
import { usePrefetchChannel } from "@/features/channel/prefetchChannel";
import { t } from "@/i18n";
import { NavMark } from "@/features/partners/PartnerBadge";
import { PendingDot } from "@/features/partners/PendingDot";

const LINK_ICON = "size-[19px] [@media(max-height:820px)]:size-[17px]";

/** The app's pages, in the sidebar or along the top (SideTopBar). */
export const NAV_LINKS: ReadonlyArray<{
  href: string;
  label: string;
  hotkey: HotkeyId;
  active(location: string): boolean;
  icon: ReactNode;
}> = [
  { href: "/", label: "Home", hotkey: "home", active: (l) => l === "/", icon: <House className={LINK_ICON} /> },
  {
    href: "/browse",
    label: "Browse",
    hotkey: "browse",
    active: (l) => l === "/browse" || l.startsWith("/category/"),
    icon: <Compass animateOnHover animateOnTap className={LINK_ICON} />,
  },
  {
    href: "/following",
    label: "Following",
    hotkey: "following",
    active: (l) => l === "/following",
    icon: <Heart animateOnHover animateOnTap className={LINK_ICON} />,
  },
  { href: "/multi", label: "Multistream", hotkey: "multi", active: (l) => l === "/multi", icon: <LayoutGrid className={LINK_ICON} /> },
  {
    href: "/reels",
    label: "Reels",
    hotkey: "reels",
    active: (l) => l === "/reels",
    icon: <Clapperboard animateOnHover animateOnTap className={LINK_ICON} />,
  },
  { href: "/events", label: "Events", hotkey: "events", active: (l) => l.startsWith("/events"), icon: <Ticket className={LINK_ICON} /> },
  {
    href: "/partners",
    label: "SideKick Partners",
    hotkey: "partners",
    active: (l) => l.startsWith("/partners"),
    icon: <NavMark className={LINK_ICON} />,
  },
];

/** The first start points at the multistream; opening it, by this link or any other way, is the answer. */
export function useMultiLinkHint(location: string): string | undefined {
  const visible = useMultiHint((s) => s.visible);
  useEffect(() => {
    void startMultiHint();
  }, []);
  useEffect(() => {
    if (location === "/multi") dismissMultiHint();
  }, [location]);
  return visible ? "motion-safe:animate-[hint-glow_2.4s_steps(12)_infinite]" : undefined;
}

/**
 * Sidebar, collapsed to icons by default and expandable (the menu button in
 * the top bar) to show names. Live followed channels sit right under
 * navigation: glance, click, watch. Offline follows follow, dimmed, for their
 * videos and clips.
 */
export function Rail() {
  const bigPictureHint = useHotkeyHint("bigPicture");
  const [location] = useLocation();
  const expanded = useSettings((s) => s.sidebarExpanded);
  const user = useSession((s) => (s.phase === "signed_in" ? s.user : null));
  const settingsOpen = useSettingsDialog((s) => s.tab !== null);
  const rail = useRailChannels(expanded);
  const navRef = useRef<HTMLElement>(null);
  // Under the mini player, cut around its video while mpv draws it under the page.
  const attachNav = useHoleClip(navRef);
  const metro = useMetroArt();
  const inked = useTsushimaArt() || metro;
  const multiHint = useMultiLinkHint(location);

  return (
    <nav
      ref={attachNav}
      aria-label={t("Main")}
      className={cn(
        "flex shrink-0 flex-col overflow-hidden transition-[width] duration-200 ease-out-quick motion-reduce:transition-none",
        expanded ? "w-60" : "w-16",
        // Over the Ghost of Tsushima theme's brush stroke and its leaves (Metro 2039: its embers and snow); over the title bar (z-30) too, as the account menu opens from here.
        inked && "relative z-[36]",
      )}
    >
      <Brand expanded={expanded} />
      <div className="flex flex-col gap-1.5 px-3 pt-1 pb-3 [@media(max-height:820px)]:gap-0.5 [@media(max-height:820px)]:pt-0.5 [@media(max-height:820px)]:pb-1.5">
        {NAV_LINKS.map((link) => (
          <RailLink
            key={link.href}
            href={link.href}
            label={t(link.label)}
            hotkey={link.hotkey}
            active={link.active(location)}
            expanded={expanded}
            className={link.href === "/multi" ? multiHint : undefined}
          >
            {link.icon}
          </RailLink>
        ))}
      </div>

      {rail.showPlatformFilter && <SidebarPlatformFilter value={rail.activePlatform} expanded={expanded} inked={inked} />}

      <div
        className={cn(
          "min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-1 [scrollbar-width:none]",
          // On the brush stroke the list runs out into the ink, with no line across its ragged edge.
          inked && "[mask-image:linear-gradient(#000_calc(100%-40px),transparent)] pb-10",
        )}
      >
        <RailChannels rail={rail} expanded={expanded} navRef={navRef} className="gap-3 [@media(max-height:820px)]:gap-2" />
      </div>

      <div
        className={cn(
          "flex flex-col gap-1.5 border-t border-white/[0.05] px-3 py-3 [@media(max-height:820px)]:gap-1 [@media(max-height:820px)]:py-2",
          inked && "border-transparent",
        )}
      >
        <button
          type="button"
          onClick={toggleBigPicture}
          aria-label={t("Big Picture")}
          title={t("Big Picture mode") + bigPictureHint}
          data-tip-side="right"
          className={cn(FOOT_BUTTON, expanded ? "w-full" : "w-10", "text-fog hover:bg-hover hover:text-paper")}
        >
          <Gamepad2 className="size-[19px] shrink-0 [@media(max-height:820px)]:size-[17px]" />
          <Reveal expanded={expanded}>{t("Big Picture")}</Reveal>
        </button>
        <button
          type="button"
          onClick={() => openSettings()}
          aria-label={t("Settings")}
          title={expanded ? undefined : t("Settings")}
          data-tip-side="right"
          className={cn(
            FOOT_BUTTON,
            "relative",
            expanded ? "w-full" : "w-10",
            settingsOpen ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
          )}
        >
          <Settings animateOnHover animateOnTap className="size-[19px] shrink-0 [@media(max-height:820px)]:size-[17px]" />
          <Reveal expanded={expanded}>{t("Settings")}</Reveal>
          <PendingDot className="absolute top-0.5 right-0.5" />
        </button>
        {user && <AccountMenu user={user} expanded={expanded} />}
      </div>
    </nav>
  );
}

/** How many offline channels the sidebar lists at first (favorites come first), and how many more each "Show more" adds. */
const OFFLINE_FIRST = 10;
const OFFLINE_MORE = 10;

/** The followed channels as the sidebar lists them: split into favorites, live and offline, for the picked platform. */
export function useRailChannels(expanded: boolean) {
  const [location] = useLocation();
  const sidebarPlatform = useSettings((s) => s.sidebarPlatform);
  const twitchSignedIn = useTwitchSession((s) => s.phase === "signed-in");
  const hidden = useSettings((s) => s.hiddenChannels);
  const allFollows = useAllFollows();
  const visibleFollows = allFollows.filter((follow) => !hidden.includes(keyOf(follow)));
  const showPlatformFilter = twitchSignedIn || visibleFollows.some((follow) => follow.platform === "twitch");
  const activePlatform = showPlatformFilter ? sidebarPlatform : "all";
  const follows =
    activePlatform === "all" ? visibleFollows : visibleFollows.filter((follow) => (follow.platform ?? "kick") === activePlatform);
  const favoriteSlugs = useFavorites((s) => s.slugs);
  const { snapshot } = useLiveFollows();
  const { favorites, live, offline } = railSections(follows, snapshot.streams, favoriteSlugs);
  const liveCount = favorites.length + live.length;
  const [offlineShown, setOfflineShown] = useState(OFFLINE_FIRST);

  const isOpen = (follow: (typeof follows)[number]) => location.split("/").slice(0, 3).join("/") === channelHref(keyOf(follow));
  const channelProps = (follow: (typeof follows)[number], stream: (typeof favorites)[number]["stream"] | null) => ({
    slug: keyOf(follow),
    active: isOpen(follow),
    expanded,
    label: stream
      ? t("{name}, live, {v2} watching", { name: follow.name, v2: formatViewers(stream.viewers) })
      : t("{name}, offline", { name: follow.name }),
    title: stream
      ? [
          follow.name,
          [t("{v1} watching", { v1: formatViewers(stream.viewers) }), formatUptime(stream.startedAt, Date.now()), stream.category?.name]
            .filter(Boolean)
            .join(" · "),
          stream.title ? stream.title.replace(/\s+/g, " ") : null,
        ]
          .filter(Boolean)
          .join("\n")
      : t("{name} · offline", { name: follow.name }),
    thumbnail: stream?.thumbnailUrl ?? null,
    name: follow.name,
    detail: stream ? (stream.category?.name ?? null) : "Offline",
    viewers: stream ? stream.viewers : null,
    favorite: favoriteSlugs.includes(keyOf(follow)),
    onToggleFavorite: () => toggleFavorite(keyOf(follow)),
    onHide: () => updateSettings({ hiddenChannels: [...hidden, keyOf(follow)] }),
  });
  const avatar = (follow: (typeof follows)[number], stream: (typeof favorites)[number]["stream"] | null) => (
    <span className="relative">
      <Avatar src={stream?.avatarUrl ?? follow.avatarUrl} name={follow.name} size={40} live={stream !== null} />
      <PlatformMark platform={follow.platform} />
    </span>
  );

  const item = (follow: (typeof follows)[number], stream: (typeof favorites)[number]["stream"] | null, dimmed = false): RailItem => ({
    id: keyOf(follow),
    props: channelProps(follow, stream),
    // Offline rows show the plain picture: no live ring, no platform mark.
    avatar: dimmed ? <Avatar src={follow.avatarUrl} name={follow.name} size={40} /> : avatar(follow, stream),
    dimmed,
    channel: { key: keyOf(follow), name: follow.name, avatarUrl: stream?.avatarUrl ?? follow.avatarUrl },
  });
  const favoriteItems = favorites.map(({ follow, stream }) => item(follow, stream));
  const liveItems = live.map(({ follow, stream }) => item(follow, stream));
  const offlineItems = offline.slice(0, offlineShown).map((follow) => item(follow, null, true));

  return {
    favoriteSlugs,
    favoriteItems,
    liveItems,
    offlineItems,
    offlineLeft: offline.length - offlineItems.length,
    showMoreOffline: () => setOfflineShown(offlineShown + OFFLINE_MORE),
    showLessOffline: () => setOfflineShown(OFFLINE_FIRST),
    liveCount,
    showPlatformFilter,
    activePlatform,
    allFollows,
    visibleFollows,
    follows,
  };
}

type RailList = ReturnType<typeof useRailChannels>;

/** The channels themselves, down the sidebar. */
export function RailChannels({
  rail,
  expanded,
  navRef,
  words = false,
  className,
}: {
  rail: RailList;
  expanded: boolean;
  navRef: React.RefObject<HTMLElement | null>;
  /** Headings as words with a count instead of small capitals; narrow, a line of the same height, so no channel moves (src/app/side). */
  words?: boolean;
  className?: string;
}) {
  const { favoriteSlugs, favoriteItems, liveItems, offlineItems, liveCount, activePlatform, allFollows, visibleFollows, follows } = rail;
  const heading = (label: string, count: number) => (
    <span className="relative flex items-baseline justify-between overflow-hidden px-1 text-[0.8125rem] font-semibold whitespace-nowrap text-paper">
      <span className={cn(!expanded && "invisible")}>{label}</span>
      {expanded ? (
        <span className="text-2xs font-medium text-fog tabular">{count}</span>
      ) : (
        <span aria-hidden className="absolute inset-x-2 top-1/2 h-px bg-seam" />
      )}
    </span>
  );
  return (
    <RailDnd navRef={navRef} items={[...favoriteItems, ...liveItems, ...offlineItems]} allFavorites={favoriteSlugs} className={className}>
      {favoriteItems.length > 0 && (
        <section aria-label={t("Favorites")} className="flex flex-col gap-1.5 [@media(max-height:820px)]:gap-1">
          {words ? (
            heading(t("Favorites"), favoriteItems.length)
          ) : (
            <span className="px-[7px] text-[0.5625rem] font-bold tracking-[0.12em] whitespace-nowrap text-signal">
              {/* The narrow sidebar has room for three letters only. */}
              {expanded ? t("FAVORITES · {length}", { length: favoriteItems.length }) : t("FAV")}
            </span>
          )}
          <SortableContext items={favoriteItems.map((item) => item.id)} strategy={verticalListSortingStrategy}>
            <ul className="flex flex-col gap-3 [@media(max-height:820px)]:gap-2">
              {favoriteItems.map((item) => (
                <SortableChannel key={item.id} item={item} />
              ))}
            </ul>
          </SortableContext>
        </section>
      )}
      {liveItems.length > 0 && (
        <section aria-label={t("Live")} className="flex flex-col gap-1.5 [@media(max-height:820px)]:gap-1">
          {words ? (
            heading(t("Live"), liveItems.length)
          ) : (
            <span className="px-[7px] text-[0.5625rem] font-bold tracking-[0.12em] whitespace-nowrap text-signal">
              {t("LIVE")}
              <Reveal expanded={expanded}> · {liveItems.length}</Reveal>
            </span>
          )}
          <ul className="flex flex-col gap-3 [@media(max-height:820px)]:gap-2">
            {liveItems.map((item) => (
              <DraggableChannel key={item.id} item={item} />
            ))}
          </ul>
        </section>
      )}
      <FollowSyncRail expanded={expanded} hasFollows={allFollows.length > 0} />
      {offlineItems.length > 0 && (
        <ul className="flex flex-col gap-3 [@media(max-height:820px)]:gap-2">
          {liveCount > 0 && <li aria-hidden className="h-px w-full shrink-0 bg-seam" />}
          {offlineItems.map((item) => (
            <DraggableChannel key={item.id} item={item} />
          ))}
          {(rail.offlineLeft > 0 || offlineItems.length > OFFLINE_FIRST) && (
            <li>
              <MoreButton
                expanded={expanded}
                left={rail.offlineLeft}
                onClick={rail.offlineLeft > 0 ? rail.showMoreOffline : rail.showLessOffline}
              />
            </li>
          )}
        </ul>
      )}
      {follows.length === 0 && visibleFollows.length > 0 && expanded && (
        <div className="flex flex-col items-start gap-1.5 px-2 py-3 text-xs text-fog">
          <span>{activePlatform === "twitch" ? t("No Twitch channels yet.") : t("No Kick channels yet.")}</span>
          <button
            type="button"
            onClick={() => updateSettings({ sidebarPlatform: "all" })}
            className="text-2xs font-medium text-signal hover:underline"
          >
            {t("Show both")}
          </button>
        </div>
      )}
    </RailDnd>
  );
}

/** Under the offline channels: lists more of them (`left` are not listed yet), or only the first ones again. */
function MoreButton({ expanded, left, onClick }: { expanded: boolean; left: number; onClick(): void }) {
  const label = left > 0 ? t("Show more") : t("Show less");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={expanded ? undefined : label}
      data-tip-side="right"
      className={cn(
        "flex h-8 items-center justify-center rounded-lg text-xs font-medium whitespace-nowrap text-fog tabular transition-colors duration-150 hover:bg-hover hover:text-paper",
        expanded ? "w-full" : "w-10",
      )}
    >
      {expanded ? label : left > 0 ? `+${Math.min(left, OFFLINE_MORE)}` : <ChevronUp className="size-4" />}
    </button>
  );
}

type SidebarPlatform = "all" | "kick" | "twitch";

const PLATFORM_CYCLE: Record<SidebarPlatform, SidebarPlatform> = {
  all: "kick",
  kick: "twitch",
  twitch: "all",
};

/**
 * Kick / Twitch / Both filter for the sidebar's channel list.
 * Expanded: a compact 3-way segmented control above the list.
 * Collapsed: a single cyclic icon button with platform tint and tooltip.
 */
export function SidebarPlatformFilter({ value, expanded, inked }: { value: SidebarPlatform; expanded: boolean; inked: boolean }) {
  const select = (next: SidebarPlatform) => updateSettings({ sidebarPlatform: next });

  if (!expanded) {
    const label =
      value === "kick"
        ? t("Channels: Kick only (click to switch)")
        : value === "twitch"
          ? t("Channels: Twitch only (click to switch)")
          : t("Channels: Kick & Twitch (click to filter)");
    return (
      <div className="flex flex-col gap-2 px-3 pb-1.5 [@media(max-height:820px)]:gap-1 [@media(max-height:820px)]:pb-1">
        {!inked && <div aria-hidden className="h-px w-full bg-white/[0.05]" />}
        <button
          type="button"
          onClick={() => select(PLATFORM_CYCLE[value])}
          aria-label={label}
          title={label}
          data-tip-side="right"
          className={cn(
            // As tall as the three-way control, or the whole list hops when the sidebar changes width.
            "flex h-7 w-10 items-center justify-center rounded-lg transition-colors duration-150",
            value === "all" ? "text-fog hover:bg-hover hover:text-paper" : "bg-signal-soft text-signal hover:bg-signal/15",
          )}
        >
          {value === "kick" ? (
            <KickMark className="h-[13px] w-auto fill-current" />
          ) : value === "twitch" ? (
            <SocialIcon platform="twitch" className="size-[15px]" />
          ) : (
            <span className="flex items-center gap-1.5" aria-hidden>
              <KickMark className="h-[11px] w-auto fill-current" />
              <SocialIcon platform="twitch" className="size-[12px]" />
            </span>
          )}
        </button>
      </div>
    );
  }

  const options: Array<{ id: SidebarPlatform; label: string; icon?: ReactNode }> = [
    {
      id: "all",
      label: t("Both"),
      // Only where the words do not fit.
      icon: (
        <span className="hidden items-center gap-1 @max-[13rem]/filter:flex">
          <KickMark className="h-[10px] w-auto fill-current" />
          <SocialIcon platform="twitch" className="size-[11px]" />
        </span>
      ),
    },
    { id: "kick", label: "Kick", icon: <KickMark className="h-[10px] w-auto fill-current" /> },
    { id: "twitch", label: "Twitch", icon: <SocialIcon platform="twitch" className="size-[11px]" /> },
  ];

  return (
    <div className="@container/filter flex flex-col gap-2 px-3 pb-1.5 [@media(max-height:820px)]:gap-1 [@media(max-height:820px)]:pb-1">
      {!inked && <div aria-hidden className="h-px w-full bg-white/[0.05]" />}
      <div
        role="group"
        aria-label={t("Filter channels by platform")}
        className={cn("grid grid-cols-3 gap-0.5 rounded-lg p-0.5", inked ? "bg-ink/55" : "bg-white/[0.035]")}
      >
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => select(opt.id)}
              aria-pressed={active}
              aria-label={opt.label}
              title={opt.label}
              className={cn(
                "flex h-6 items-center justify-center gap-1.5 rounded-md text-[0.6875rem] font-semibold transition-colors duration-150",
                active
                  ? opt.id === "all"
                    ? "bg-white/[0.09] text-paper"
                    : "bg-signal-soft text-signal"
                  : "text-fog hover:bg-hover hover:text-paper",
              )}
            >
              {opt.icon}
              <span className="@max-[13rem]/filter:hidden">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type ChannelProps = Omit<Parameters<typeof RailChannel>[0], "children" | "dimmed" | "sortable">;

type RailItem = { id: string; props: ChannelProps; avatar: ReactNode; dimmed: boolean; channel: DraggedChannel };

const DROP_BACK = { duration: 220, easing: "cubic-bezier(0.25, 1, 0.5, 1)" };
/** How far past the sidebar's edge the pointer goes before the channel counts as taken out of it. */
const LEAVE_PX = 8;

/**
 * Dragging in the sidebar. The live favorites are rearranged by dragging (the others slide aside and leave a gap, the dragged one is
 * lifted over the list; dropping saves the order, the offline favorites keep their places in it). Any channel can also be taken out
 * of the sidebar: past its edge it becomes a bubble that goes anywhere, and dropped on a player (or the multistream) it joins a
 * multistream there (see features/multistream/channelDrag).
 */
function RailDnd({
  navRef,
  items,
  allFavorites,
  className,
  children,
}: {
  navRef: React.RefObject<HTMLElement | null>;
  items: RailItem[];
  allFavorites: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [landedOutside, setLandedOutside] = useState(false);
  const outside = useChannelDrag((s) => s.outside);
  // A drag that ends on the link would otherwise also click it.
  const justDragged = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const active = items.find((item) => item.id === activeId);
  const favoriteIds = items.filter((item) => allFavorites.includes(item.id)).map((item) => item.id);
  const edge = () => (navRef.current?.getBoundingClientRect().right ?? Infinity) + LEAVE_PX;

  // In the sidebar a channel only moves up and down; out of it, it follows the pointer.
  const followPointer: Modifier = ({ transform }) => (useChannelDrag.getState().outside ? transform : { ...transform, x: 0 });
  // Out of the sidebar nothing in it is under the channel, so the favorites stop making room for it.
  const collide: CollisionDetection = (args) => (args.pointerCoordinates && args.pointerCoordinates.x > edge() ? [] : closestCenter(args));

  // The real pointer, followed while dragging: dnd-kit's own delta is the one after the modifier, which holds x at 0 in the sidebar.
  const stopTracking = useRef<(() => void) | null>(null);
  const track = (event: PointerEvent) => {
    const out = event.clientX > edge();
    const over = out ? dropTargetAt(event.clientX, event.clientY) : null;
    const state = useChannelDrag.getState();
    if (state.outside !== out || state.over !== over) useChannelDrag.setState({ outside: out, over });
  };
  useEffect(() => () => stopTracking.current?.(), []);

  const finish = () => {
    stopTracking.current?.();
    stopTracking.current = null;
    setActiveId(null);
    useChannelDrag.setState({ channel: null, outside: false, over: null });
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 80);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { channel, outside: out, over } = useChannelDrag.getState();
    setLandedOutside(out);
    finish();
    if (out) {
      if (channel && over) dropChannel(over, channel);
      return;
    }
    const from = String(event.active.id);
    const to = event.over ? String(event.over.id) : null;
    if (!to || from === to || !favoriteIds.includes(from) || !favoriteIds.includes(to)) return;
    const next = arrayMove(favoriteIds, favoriteIds.indexOf(from), favoriteIds.indexOf(to));
    setFavoriteOrder(applySubsetOrder(allFavorites, next));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      modifiers={[followPointer]}
      // No sideways auto-scroll: it would slide the whole sidebar when the pointer drifts right.
      autoScroll={{ threshold: { x: 0, y: 0.15 } }}
      onDragStart={(event) => {
        const id = String(event.active.id);
        setActiveId(id);
        setLandedOutside(false);
        useChannelDrag.setState({ channel: items.find((item) => item.id === id)?.channel ?? null, outside: false, over: null });
        stopTracking.current?.();
        window.addEventListener("pointermove", track);
        stopTracking.current = () => window.removeEventListener("pointermove", track);
      }}
      onDragEnd={onDragEnd}
      onDragCancel={finish}
    >
      {/* A box of its own, not "contents": the smooth scrolling measures it to learn that the list has grown (smoothScroll.ts). */}
      <div
        className={cn("flex flex-col", className)}
        onClickCapture={(e) => justDragged.current && (e.preventDefault(), e.stopPropagation())}
      >
        {children}
      </div>
      {/* On the body: the sidebar clips what overflows it, and the channel has to be seen over the whole window. */}
      {createPortal(
        // Dropped out of the sidebar it does not fly back: it went where it was dropped (or nowhere).
        <DragOverlay dropAnimation={landedOutside ? null : DROP_BACK}>
          {active &&
            (outside ? (
              <ChannelBubble channel={active.channel} />
            ) : (
              <LiftedChannel expanded={active.props.expanded}>
                <RailChannel {...active.props} dimmed={active.dimmed} lifted>
                  {active.avatar}
                </RailChannel>
              </LiftedChannel>
            ))}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

/** The channel once it is out of the sidebar: its picture and name in a pill, carried by the pointer. */
/**
 * The channel while it is held. It swells with a transition, not a keyframe animation: when the drag ends, dnd-kit mounts a copy
 * of it for the drop animation, and a keyframe animation would start over on the copy (a flash, then a late snap).
 */
function LiftedChannel({ expanded, children }: { expanded: boolean; children: ReactNode }) {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setUp(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ul
      className={cn(
        "transition-[scale,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
        up ? "scale-[1.03]" : "scale-100",
        !expanded && "rounded-full",
        !expanded && up && "shadow-[var(--shadow-pop)]",
      )}
    >
      {children}
    </ul>
  );
}

function SortableChannel({ item }: { item: RailItem }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    transition: { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  });
  return (
    <RailChannel
      {...item.props}
      dimmed={item.dimmed}
      sortable={{
        ref: setNodeRef,
        style: { transform: CSS.Translate.toString(transform), transition },
        // The row stays a plain list item with its link; only the pointer drags (the settings list sorts by keyboard).
        handlers: { ...listeners, onKeyDown: undefined, "aria-describedby": attributes["aria-describedby"] },
        placeholder: isDragging,
        grab: true,
      }}
    >
      {item.avatar}
    </RailChannel>
  );
}

/** A channel outside the favorites: it stays in place, but can be taken out of the sidebar (onto a player). */
function DraggableChannel({ item }: { item: RailItem }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.id });
  return (
    <RailChannel
      {...item.props}
      dimmed={item.dimmed}
      sortable={{
        ref: setNodeRef,
        style: {},
        handlers: { ...listeners, onKeyDown: undefined, "aria-describedby": attributes["aria-describedby"] },
        placeholder: isDragging,
        grab: false,
      }}
    >
      {item.avatar}
    </RailChannel>
  );
}

const FOOT_BUTTON =
  "flex h-10 items-center gap-3 rounded-lg px-[10.5px] text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-150 [@media(max-height:820px)]:h-8 [@media(max-height:820px)]:px-[11.5px]";

/** The top of the sidebar, level with the toolbar: the collapse button and the wordmark. Part of the window's title bar. */
function Brand({ expanded }: { expanded: boolean }) {
  const sidebarHint = useHotkeyHint("sidebar");
  return (
    <div data-tauri-drag-region className="flex h-14 shrink-0 items-center gap-1 px-3">
      <button
        type="button"
        onClick={() => updateSettings({ sidebarExpanded: !expanded })}
        aria-label={expanded ? t("Collapse the sidebar") : t("Expand the sidebar")}
        aria-expanded={expanded}
        title={`${expanded ? t("Collapse the sidebar") : t("Expand the sidebar")}${sidebarHint}`}
        data-tip-side="right"
        className="flex size-10 shrink-0 items-center justify-center rounded-lg text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
      >
        {expanded ? <PanelLeftClose className="size-[19px]" /> : <PanelLeftOpen className="size-[19px]" />}
      </button>
      <Reveal expanded={expanded} className="min-w-0">
        <Link
          href="/"
          aria-label={t("SideKick home")}
          tabIndex={expanded ? undefined : -1}
          className="flex h-10 items-center rounded-lg px-1.5 transition-opacity duration-150 hover:opacity-85"
        >
          <SideKickLogo height={16} />
        </Link>
      </Reveal>
    </div>
  );
}

function RailLink({
  href,
  label,
  hotkey,
  active,
  expanded,
  className,
  children,
}: {
  href: string;
  label: string;
  hotkey: HotkeyId;
  active: boolean;
  expanded: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hint = useHotkeyHint(hotkey);
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      data-rail-link={expanded ? "wide" : "narrow"}
      title={label + hint}
      data-tip-side="right"
      className={cn(
        "flex h-10 items-center gap-3 rounded-lg px-[10.5px] text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-150 [@media(max-height:820px)]:h-8 [@media(max-height:820px)]:px-[11.5px]",
        expanded ? "w-full" : "w-10",
        active ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
        className,
      )}
    >
      <span className="shrink-0">{children}</span>
      <Reveal expanded={expanded}>{t(label)}</Reveal>
    </Link>
  );
}

function RailChannel({
  slug,
  active,
  expanded,
  label,
  title,
  thumbnail,
  name,
  detail,
  viewers,
  favorite,
  onToggleFavorite,
  onHide,
  dimmed = false,
  lifted = false,
  sortable,
  children,
}: {
  slug: string;
  active: boolean;
  expanded: boolean;
  label: string;
  title: string;
  /** The stream's preview picture, shown in the hover card. */
  thumbnail: string | null;
  name: string;
  /** Category while live, "Offline" otherwise. */
  detail: string | null;
  viewers: number | null;
  favorite: boolean;
  onToggleFavorite(): void;
  /** Leaves the channel out of the sidebar (Settings, Hidden channels, brings it back). */
  onHide(): void;
  dimmed?: boolean;
  /** The copy that follows the pointer while dragging. */
  lifted?: boolean;
  /** Set on a favorite that can be dragged. */
  sortable?: {
    ref(node: HTMLElement | null): void;
    style: CSSProperties;
    handlers: Record<string, unknown>;
    placeholder: boolean;
    grab: boolean;
  };
  children: ReactNode;
}) {
  const prefetch = usePrefetchChannel(slug);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const avatar = useRef<HTMLSpanElement>(null);
  return (
    <li
      ref={sortable?.ref}
      style={sortable?.style}
      {...sortable?.handlers}
      onContextMenu={(event) => {
        if (lifted) return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
      className={cn("group/rail relative shrink-0", sortable && "touch-none", sortable?.placeholder && "opacity-30")}
    >
      <span
        className={cn(
          "absolute top-1/2 -left-[10px] w-[3px] -translate-y-1/2 rounded-r-full transition-[height] duration-150",
          dimmed ? "bg-mist" : "bg-signal",
          active ? "h-6" : "h-0",
        )}
      />
      <Link
        href={channelHref(slug)}
        {...prefetch}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        // Expanded, a live channel still gets the card (its title and picture are not in the row); an offline one has nothing more to say.
        title={expanded && viewers === null ? undefined : title}
        data-tip-side="right"
        data-tip-marquee={viewers !== null ? "" : undefined}
        data-tip-image={viewers !== null ? (thumbnail ?? undefined) : undefined}
        data-tip-preview={viewers !== null && thumbnail ? slug : undefined}
        draggable={false}
        className={cn(
          // As wide as the sidebar also when narrow (40px then): folding, the names fade where they are and the numbers do not jump.
          "group/link relative isolate flex w-full items-center gap-3 rounded-lg transition-[transform,translate,scale,opacity,background-color] duration-150 ease-out-quick",
          expanded ? "pr-3" : "hover:scale-[1.06]",
          sortable?.grab && "cursor-grab active:cursor-grabbing",
          lifted && "cursor-grabbing",
          dimmed && !active && "opacity-45 hover:opacity-100",
        )}
      >
        {expanded && (
          // The card goes round the whole avatar, 4px beyond it on every side: its left end is a half circle about it.
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute -inset-y-1 right-0 -left-1 -z-10 rounded-l-3xl rounded-r-2xl bg-hover",
              // The lifted card looks like the hover card plus a shadow, and the hover card appears at once: where the dropped row
              // lands under the pointer the one hands over to the other without a flash. It only fades out when the pointer leaves.
              lifted
                ? "shadow-[var(--shadow-pop)]"
                : "opacity-0 transition-opacity duration-150 group-hover/link:opacity-100 group-hover/link:duration-0",
            )}
          />
        )}
        <span
          ref={avatar}
          className={cn(
            "relative flex shrink-0",
            dimmed && !active && "grayscale transition-[filter] duration-150 group-hover/link:grayscale-0",
          )}
        >
          {children}
        </span>
        <Reveal expanded={expanded} className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn("truncate text-[0.8125rem] font-medium", active ? "text-signal" : "text-paper")}>{name}</span>
            {detail && <span className="truncate text-2xs text-fog">{t(detail)}</span>}
          </span>
          {viewers !== null && (
            <span className="flex shrink-0 items-center gap-1.5 text-2xs text-mist tabular">
              <span className="size-1.5 rounded-full bg-signal" />
              {formatViewers(viewers)}
            </span>
          )}
        </Reveal>
      </Link>
      {!lifted && (
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-label={favorite ? t("Remove {name} from favorites", { name: name }) : t("Add {name} to favorites", { name: name })}
          aria-pressed={favorite}
          title={favorite ? t("Remove from favorites") : t("Add to favorites")}
          className={cn(
            "absolute -top-1 flex size-4 items-center justify-center rounded-full bg-graphite text-fog opacity-0 ring-1 ring-white/10 transition-[opacity,color] duration-150 group-hover/rail:opacity-100 hover:text-[#f5c518] focus-visible:opacity-100",
            expanded ? "right-1" : "-right-1",
            favorite && "text-[#f5c518]",
          )}
        >
          <Star animateOnHover animateOnTap className={cn("size-2.5", favorite && "fill-current")} />
        </button>
      )}
      {menu && (
        <ContextMenu
          at={menu}
          title={name}
          onClose={closeMenu}
          items={[
            {
              label: favorite ? t("Remove from favorites") : t("Add to favorites"),
              icon: Star,
              iconClassName: favorite ? "fill-[#f5c518] text-[#f5c518]" : undefined,
              onSelect: onToggleFavorite,
            },
            {
              label: t("Copy link"),
              icon: LinkIcon,
              onSelect: () => avatar.current && copyLink(pageUrlFor(channelHref(slug))!, avatar.current, "right"),
            },
            { label: t("Hide from sidebar"), icon: EyeOff, onSelect: onHide },
          ]}
        />
      )}
    </li>
  );
}

/**
 * Text that is always laid out, so nothing moves when the sidebar changes width:
 * the narrow sidebar clips it and it fades in once there is room (after the width has
 * started opening), and out at once on collapse.
 */
function Reveal({ expanded, className, children }: { expanded: boolean; className?: string; children: ReactNode }) {
  return (
    <span
      aria-hidden={!expanded}
      className={cn("transition-opacity duration-150", expanded ? "opacity-100 delay-100" : "pointer-events-none opacity-0", className)}
    >
      {children}
    </span>
  );
}
