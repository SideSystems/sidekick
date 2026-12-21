import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { channelHref, channelKey, keyOf } from "@/lib/channelKey";
import { SocialIcon } from "@/components/SocialIcon";
import { searchTwitch } from "@/platforms/twitch/directory";
import { Command, defaultFilter } from "cmdk";
import { useQuery } from "@tanstack/react-query";
import { Crown, Gamepad2, Gift, Home, Settings as SettingsIcon } from "lucide-react";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { BigPictureSearch } from "@/features/bigpicture/BigPictureSearch";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { Compass } from "@/components/animate-ui/icons/compass";
import { Heart } from "@/components/animate-ui/icons/heart";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { PlatformMark } from "@/components/PlatformMark";
import { describeError } from "@/kick/errors";
import { ViewerCount } from "@/components/LiveSignal";
import { openSettings, setPaletteOpen, useUi } from "@/app/ui";
import { isFollowing, useLibrary, useAllFollows } from "@/features/library/library";
import { ChannelBubble, dropChannel, dropTargetAt, useChannelDrag, type DraggedChannel } from "@/features/multistream/channelDrag";
import { cn } from "@/lib/cn";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { searchKick } from "@/kick/unofficial/search";
import { PartnerSealIcon } from "@/features/partners/PartnerBadge";
import { t } from "@/i18n";

const SEARCH_DEBOUNCE_MS = 200;
const SEARCH_MIN_CHARS = 2;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const ITEM =
  "flex h-10 items-center gap-3 rounded-lg px-3 text-[0.8125rem] text-mist transition-colors duration-75 data-[selected=true]:bg-signal-soft data-[selected=true]:text-paper";
const GROUP =
  "px-1.5 pb-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-fog [&_[cmdk-group-heading]]:uppercase";

/**
 * Instant results come from local data (follows, recents); Kick's own search
 * (search.kick.com) adds matching channels and live streams as you type. Followed channels rank first. Any channel row can be
 * dragged onto a player or the multistream, like a channel from the sidebar.
 */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const bigPicture = useUi((s) => s.bigPicture);
  if (!open) return null;
  return bigPicture ? <BigPictureSearch /> : <Palette />;
}

function Palette() {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const follows = useAllFollows();
  const recents = useLibrary((s) => s.recents);
  const { snapshot } = useLiveFollows();
  const term = useDebounced(query.trim(), SEARCH_DEBOUNCE_MS);
  const search = useQuery({
    queryKey: ["kick-search", term.toLowerCase()],
    queryFn: () => searchKick(term),
    enabled: term.length >= SEARCH_MIN_CHARS,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const twitchSearch = useQuery({
    queryKey: ["twitch-search", term.toLowerCase()],
    queryFn: () => searchTwitch(term),
    enabled: term.length >= SEARCH_MIN_CHARS,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const results = query.trim().length >= SEARCH_MIN_CHARS ? search.data : undefined;
  const twitchResults = query.trim().length >= SEARCH_MIN_CHARS ? twitchSearch.data : undefined;
  // Followed channels are already listed (and ranked first) under Following.
  const kickChannels = results?.channels.filter((c) => !isFollowing(c.slug)) ?? [];
  // Search results are always shown (cmdk does not filter them), so "No matches" would sit next to them.
  const anyRemote =
    (results?.streams.length ?? 0) +
      kickChannels.length +
      (results?.categories.length ?? 0) +
      (twitchResults?.channels.length ?? 0) +
      (twitchResults?.categories.length ?? 0) >
    0;

  const close = () => setPaletteOpen(false);
  const go = (path: string) => {
    navigate(path);
    close();
  };
  const drag = useSearchDrag(close);

  const recentOnly = recents.filter((r) => !follows.some((f) => f.slug === r.slug));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Search")}
      className={cn(
        "fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] transition-opacity duration-150 motion-safe:animate-[fade-in_120ms_ease-out]",
        // Out of the way while a channel is carried to a player underneath (elementsFromPoint skips it too).
        drag.channel && "pointer-events-none opacity-0",
      )}
      onMouseDown={close}
    >
      <Command
        label={t("Search")}
        loop
        filter={rankFollowsFirst}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
        className="w-[600px] max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
      >
        <Command.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder={t("Search Kick and Twitch channels, streams and categories")}
          className="h-14 w-full border-b border-seam bg-transparent px-5 text-[0.9375rem] text-paper outline-none placeholder:text-fog"
        />
        <Command.List className="max-h-[min(480px,60vh)] overflow-y-auto py-1">
          {!anyRemote && <Command.Empty className="px-4 py-3 text-xs text-fog">{t("No matches.")}</Command.Empty>}

          {follows.length > 0 && (
            <Command.Group heading="Following" className={GROUP}>
              {follows.map((f) => {
                const stream = snapshot.streams.get(keyOf(f));
                return (
                  <Command.Item
                    key={keyOf(f)}
                    value={`${FOLLOW_PREFIX}${f.name} ${f.slug}`}
                    data-tab-path={channelHref(keyOf(f))}
                    onSelect={() => go(channelHref(keyOf(f)))}
                    onPointerDown={drag.start({ key: keyOf(f), name: f.name, avatarUrl: stream?.avatarUrl ?? f.avatarUrl })}
                    className={ITEM}
                  >
                    <Avatar src={f.avatarUrl} name={f.name} size={22} live={!!stream} />
                    <span className="flex-1 truncate">{f.name}</span>
                    {stream && <ViewerCount viewers={stream.viewers} />}
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}

          {recentOnly.length > 0 && (
            <Command.Group heading={t("Recently watched")} className={GROUP}>
              {recentOnly.map((r) => (
                <Command.Item
                  key={keyOf(r)}
                  value={`${r.name} ${r.slug}`}
                  data-tab-path={channelHref(keyOf(r))}
                  onSelect={() => go(channelHref(keyOf(r)))}
                  onPointerDown={drag.start({ key: keyOf(r), name: r.name, avatarUrl: r.avatarUrl })}
                  className={ITEM}
                >
                  <Avatar src={r.avatarUrl} name={r.name} size={22} />
                  <span className="flex-1 truncate">{r.name}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {results && results.streams.length > 0 && (
            <Command.Group heading={t("Live now")} className={GROUP} forceMount>
              {results.streams.map((stream) => (
                <Command.Item
                  key={stream.slug}
                  value={`stream:${stream.slug}`}
                  forceMount
                  data-tab-path={channelHref(keyOf(stream))}
                  onSelect={() => go(channelHref(keyOf(stream)))}
                  onPointerDown={drag.start({ key: keyOf(stream), name: stream.slug, avatarUrl: null })}
                  className={`${ITEM} h-14`}
                >
                  <span className="relative h-10 w-[72px] shrink-0 overflow-hidden rounded-md bg-raised">
                    {stream.thumbnailUrl && (
                      <img src={stream.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
                    )}
                    <span className="absolute top-0.5 left-0.5 rounded-[3px] bg-signal px-1 text-[0.5625rem] leading-[14px] font-bold text-signal-ink">
                      {t("LIVE")}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold text-paper">{stream.slug}</span>
                    <span className="truncate text-xs text-fog">{stream.title}</span>
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {kickChannels.length > 0 && (
            <Command.Group heading="Channels" className={GROUP} forceMount>
              {kickChannels.map((channel) => (
                <Command.Item
                  key={channel.slug}
                  value={`channel:${channel.slug}`}
                  forceMount
                  data-tab-path={channelHref(keyOf(channel))}
                  onSelect={() => go(channelHref(keyOf(channel)))}
                  onPointerDown={drag.start({ key: keyOf(channel), name: channel.username, avatarUrl: channel.avatarUrl })}
                  className={ITEM}
                >
                  <Avatar src={channel.avatarUrl} name={channel.username} size={22} live={channel.live} />
                  <span className="flex min-w-0 flex-1 items-center gap-1 truncate">
                    {channel.username}
                    {channel.verified && (
                      <BadgeCheck animateOnHover animateOnTap className="size-3.5 shrink-0 text-signal" aria-label={t("Verified")} />
                    )}
                  </span>
                  {channel.live && (
                    <span className="rounded-[4px] bg-signal px-1.5 py-px text-[0.625rem] font-bold tracking-[0.06em] text-signal-ink">
                      {t("LIVE")}
                    </span>
                  )}
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {results && results.categories.length > 0 && (
            <Command.Group heading="Categories" className={GROUP} forceMount>
              {results.categories.map((category) => (
                <Command.Item
                  key={category.slug}
                  value={`category:${category.slug}`}
                  forceMount
                  data-tab-path={`/category/${category.slug}`}
                  onSelect={() => go(`/category/${category.slug}`)}
                  className={`${ITEM} h-12`}
                >
                  <span className="h-9 w-[27px] shrink-0 overflow-hidden rounded bg-raised">
                    {category.thumbnailUrl && (
                      <img src={category.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
                    )}
                  </span>
                  <span className="flex-1 truncate">{category.name}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {twitchResults && (twitchResults.channels.length > 0 || twitchResults.categories.length > 0) && (
            <Command.Group heading="Twitch" className={GROUP} forceMount>
              {twitchResults.channels.map((channel) => (
                <Command.Item
                  key={channel.login}
                  value={`twitch-channel:${channel.login}`}
                  forceMount
                  data-tab-path={channelHref(channelKey("twitch", channel.login))}
                  onSelect={() => go(channelHref(channelKey("twitch", channel.login)))}
                  onPointerDown={drag.start({ key: channelKey("twitch", channel.login), name: channel.name, avatarUrl: channel.avatarUrl })}
                  className={ITEM}
                >
                  <span className="relative shrink-0">
                    <Avatar src={channel.avatarUrl} name={channel.name} size={22} live={channel.viewers !== null} />
                    <PlatformMark platform="twitch" size={11} />
                  </span>
                  <span className="flex-1 truncate">{channel.name}</span>
                  {channel.viewers !== null && <ViewerCount viewers={channel.viewers} />}
                </Command.Item>
              ))}
              {twitchResults.categories.map((category) => (
                <Command.Item
                  key={category.slug}
                  value={`twitch-category:${category.slug}`}
                  forceMount
                  data-tab-path={`/category/${category.slug}`}
                  onSelect={() => go(`/category/${category.slug}`)}
                  className={`${ITEM} h-12`}
                >
                  <span className="h-9 w-[27px] shrink-0 overflow-hidden rounded bg-raised">
                    {category.thumbnailUrl && (
                      <img src={category.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
                    )}
                  </span>
                  <span className="flex-1 truncate">{category.name}</span>
                  <SocialIcon platform="twitch" className="size-3.5 text-[#a970ff]" />
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {search.isFetching && term.length >= SEARCH_MIN_CHARS && !results && (
            <p className="px-4 py-2 text-xs text-fog">{t("Searching Kick…")}</p>
          )}

          {search.error && term.length >= SEARCH_MIN_CHARS && (
            <p className="px-4 py-2 text-xs text-fog">
              {t("Kick search unavailable:")} {describeError(search.error)}
            </p>
          )}

          <Command.Group heading="Go to" className={GROUP}>
            <Command.Item value="home" data-tab-path={"/"} onSelect={() => go("/")} className={ITEM}>
              <Home className="size-4 text-fog" /> {t("Home")}
            </Command.Item>
            <Command.Item value="browse categories" data-tab-path={"/browse"} onSelect={() => go("/browse")} className={ITEM}>
              <Compass animateOnHover animateOnTap className="size-4 text-fog" /> {t("Browse")}
            </Command.Item>
            <Command.Item value="sidekick partners" data-tab-path={"/partners"} onSelect={() => go("/partners")} className={ITEM}>
              <PartnerSealIcon className="size-4 text-fog" /> {t("SideKick Partners")}
            </Command.Item>
            <Command.Item value="drops rewards inventory" data-tab-path={"/drops"} onSelect={() => go("/drops")} className={ITEM}>
              <Gift className="size-4 text-fog" /> {t("Drops")}
            </Command.Item>
            <Command.Item
              value="subscriptions subs"
              data-tab-path={"/subscriptions"}
              onSelect={() => go("/subscriptions")}
              className={ITEM}
            >
              <Crown className="size-4 text-fog" /> {t("Subscriptions")}
            </Command.Item>
            <Command.Item value="collectibles badges" data-tab-path={"/collectibles"} onSelect={() => go("/collectibles")} className={ITEM}>
              <Sparkles animateOnHover animateOnTap className="size-4 text-fog" /> {t("Collectibles")}
            </Command.Item>
            <Command.Item value="following" data-tab-path={"/following"} onSelect={() => go("/following")} className={ITEM}>
              <Heart animateOnHover animateOnTap className="size-4 text-fog" /> {t("Following")}
            </Command.Item>
            <Command.Item
              value="settings"
              onSelect={() => {
                setPaletteOpen(false);
                openSettings();
              }}
              className={ITEM}
            >
              <SettingsIcon className="size-4 text-fog" /> {t("Settings")}
            </Command.Item>
            <Command.Item
              value="big picture mode keyboard couch tv controller"
              onSelect={() => {
                setPaletteOpen(false);
                toggleBigPicture();
              }}
              className={ITEM}
            >
              <Gamepad2 className="size-4 text-fog" /> {t("Big Picture mode")}
            </Command.Item>
          </Command.Group>
        </Command.List>
      </Command>
      {drag.channel &&
        createPortal(
          <div className="pointer-events-none fixed z-[60]" style={{ left: drag.at.x + 12, top: drag.at.y + 12 }}>
            <ChannelBubble channel={drag.channel} />
          </div>,
          document.body,
        )}
    </div>
  );
}

const FOLLOW_PREFIX = "follow:";

/** cmdk's own matching, with followed channels a step above everything else that matches. */
function rankFollowsFirst(value: string, search: string, keywords?: string[]): number {
  if (!value.startsWith(FOLLOW_PREFIX)) return defaultFilter(value, search, keywords);
  const score = defaultFilter(value.slice(FOLLOW_PREFIX.length), search, keywords);
  return score > 0 ? score + 1 : 0;
}

const DRAG_START_PX = 6;

/**
 * Carrying a channel row out of the search onto a player or the multistream, as from the sidebar (features/multistream/channelDrag).
 * Past a few pixels the search fades out of the way and the channel follows the pointer; dropped on a target it lands there and the
 * search closes, dropped anywhere else the search comes back.
 */
function useSearchDrag(close: () => void) {
  const [channel, setChannel] = useState<DraggedChannel | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (dragged: DraggedChannel) => (down: ReactPointerEvent) => {
    if (down.button !== 0) return;
    stop.current?.();
    const from = { x: down.clientX, y: down.clientY };
    let carrying = false;
    const move = (event: PointerEvent) => {
      if (!carrying) {
        if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_START_PX) return;
        carrying = true;
        window.getSelection()?.removeAllRanges();
        setChannel(dragged);
        useChannelDrag.setState({ channel: dragged, outside: true, over: null });
      }
      setAt({ x: event.clientX, y: event.clientY });
      const over = dropTargetAt(event.clientX, event.clientY);
      if (useChannelDrag.getState().over !== over) useChannelDrag.setState({ over });
    };
    const finish = (drop: boolean) => {
      const { over } = useChannelDrag.getState();
      stop.current?.();
      if (!carrying) return;
      // The click that ends a drag must not also pick a row or press what is under it.
      const swallow = (event: MouseEvent) => (event.preventDefault(), event.stopPropagation());
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 80);
      if (drop && over && dropChannel(over, dragged)) close();
      else setChannel(null);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !carrying) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape, true);
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
      stop.current = null;
      if (carrying) useChannelDrag.setState({ channel: null, outside: false, over: null });
    };
  };

  return { channel, at, start };
}
