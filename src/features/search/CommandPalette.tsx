import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { channelHref, channelKey, keyOf, parseChannelKey } from "@/lib/channelKey";
import { SocialIcon } from "@/components/SocialIcon";
import { searchTwitch } from "@/platforms/twitch/directory";
import { Command, defaultFilter } from "cmdk";
import { useQuery } from "@tanstack/react-query";
import { Crown, Gamepad2, Gift, Home, Settings as SettingsIcon, X } from "lucide-react";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { BigPictureSearch } from "@/features/bigpicture/BigPictureSearch";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { Compass } from "@/components/animate-ui/icons/compass";
import { Heart } from "@/components/animate-ui/icons/heart";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { KickMark } from "@/components/PlatformMark";
import { describeError } from "@/kick/errors";
import { ViewerCount } from "@/components/LiveSignal";
import { openSettings, setPaletteOpen, useUi } from "@/app/ui";
import { useLibrary, useAllFollows } from "@/features/library/library";
import { ChannelBubble, dropChannel, dropTargetAt, useChannelDrag, type DraggedChannel } from "@/features/multistream/channelDrag";
import { cn } from "@/lib/cn";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { searchKick } from "@/kick/unofficial/search";
import { clearSearchHistory, forgetSearch, rememberSearch, searchRank, useSearchHistory, type SearchEntry } from "./searchHistory";
import { MarkGlyph } from "@/features/partners/PartnerBadge";
import { t } from "@/i18n";

const SEARCH_DEBOUNCE_MS = 200;
const SEARCH_MIN_CHARS = 2;
/** Channels per group while nothing is typed. */
const MAX_BEFORE_TYPING = 5;
const AVATAR = 28;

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
  "px-1.5 pb-1 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fog";

/**
 * Before anything is typed it offers what was opened from it last (searchHistory.ts). Instant results come from local data (follows, recents); Kick's own search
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
  const typed = query.trim() !== "";
  const history = useSearchHistory((s) => s.entries);
  // Followed channels are already listed (and ranked first) under Following.
  const followed = new Set(follows.map(keyOf));
  const watched = recents.filter((r) => !followed.has(keyOf(r)));
  const listed = new Set([...followed, ...watched.map(keyOf)]);
  const kickStreams = new Map((results?.streams ?? []).map((s) => [keyOf(s), s]));
  const allFound: FoundChannel[] = [
    ...(results?.channels ?? []).map((c) => ({
      key: channelKey("kick", c.slug),
      slug: c.slug,
      name: c.username,
      avatarUrl: c.avatarUrl,
      live: c.live || kickStreams.has(channelKey("kick", c.slug)),
      viewers: null,
      title: kickStreams.get(channelKey("kick", c.slug))?.title ?? null,
      thumbnailUrl: kickStreams.get(channelKey("kick", c.slug))?.thumbnailUrl ?? null,
      verified: c.verified,
    })),
    ...(twitchResults?.channels ?? []).map((c) => ({
      key: channelKey("twitch", c.login),
      slug: c.login,
      name: c.name,
      avatarUrl: c.avatarUrl,
      live: c.viewers !== null,
      viewers: c.viewers,
      title: c.title,
      thumbnailUrl: c.thumbnailUrl,
      verified: false,
    })),
  ];
  // Also for the channels listed from local data, which knows only of the followed ones whether they are live.
  const liveFound = new Map(allFound.filter((c) => c.live).map((c) => [c.key, c]));
  const channels = allFound
    .filter((c) => !listed.has(c.key))
    .sort((a, b) => searchRank([b.name, b.slug], query, b.live) - searchRank([a.name, a.slug], query, a.live));
  const found = new Set([...listed, ...channels.map((c) => c.key)]);
  const streams = (results?.streams ?? []).filter((s) => !found.has(keyOf(s)));
  const categories = [...(results?.categories ?? []), ...(twitchResults?.categories ?? [])];
  // Search results are always shown (cmdk does not filter them), so "No matches" would sit next to them.
  const anyRemote = channels.length + streams.length + categories.length > 0;

  // Before anything is typed: what was opened from here last, who is live, what was watched. Typing goes through all of them.
  const inHistory = new Set(history.filter((e) => e.kind === "channel").map((e) => e.id));
  const shownFollows = typed
    ? follows
    : follows
        .filter((f) => snapshot.streams.has(keyOf(f)) && !inHistory.has(keyOf(f)))
        .sort((a, b) => (snapshot.streams.get(keyOf(b))?.viewers ?? 0) - (snapshot.streams.get(keyOf(a))?.viewers ?? 0))
        .slice(0, MAX_BEFORE_TYPING);
  const shownWatched = typed ? watched : watched.filter((r) => !inHistory.has(keyOf(r))).slice(0, MAX_BEFORE_TYPING);

  const close = () => setPaletteOpen(false);
  const go = (path: string) => {
    navigate(path);
    close();
  };
  const drag = useSearchDrag(close);
  /** What every row that opens a channel or a category has in common: opening it, here or in a new panel, puts it in the history. */
  const opens = (entry: SearchEntry) => {
    const path = entry.kind === "channel" ? channelHref(entry.id) : `/category/${entry.id}`;
    const carry = entry.kind === "channel" ? drag.start({ key: entry.id, name: entry.name, avatarUrl: entry.imageUrl }) : undefined;
    return {
      "data-tab-path": path,
      onSelect: () => {
        rememberSearch(entry);
        go(path);
      },
      onPointerDown: (event: ReactPointerEvent) => {
        // A middle click or Ctrl+click opens a panel (features/tabs), which never gets to `onSelect`.
        if (event.button === 1 || (event.button === 0 && event.ctrlKey)) rememberSearch(entry);
        else carry?.(event);
      },
    };
  };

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

          {!typed && history.length > 0 && (
            <Command.Group heading={t("Recent searches")} className={GROUP}>
              {history.map((entry) => {
                const stream = entry.kind === "channel" ? snapshot.streams.get(entry.id) : undefined;
                return (
                  <Command.Item
                    key={`${entry.kind}:${entry.id}`}
                    value={`history:${entry.kind}:${entry.id}`}
                    {...opens(entry)}
                    className={cn(ITEM, "group/item", stream && LIVE_ITEM)}
                  >
                    {entry.kind === "channel" ? (
                      <Avatar src={entry.imageUrl} name={entry.name} size={AVATAR} live={!!stream} />
                    ) : (
                      <CategoryArt url={entry.imageUrl} />
                    )}
                    <RowText name={entry.name} title={stream?.title} />
                    {stream && <LiveNow {...stream} />}
                    <button
                      type="button"
                      tabIndex={-1}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        forgetSearch(entry);
                      }}
                      aria-label={t("Remove {name} from the search history", { name: entry.name })}
                      title={t("Remove from the search history")}
                      className="flex size-6 items-center justify-center rounded-md text-fog opacity-0 transition-opacity group-hover/item:opacity-100 group-data-[selected=true]/item:opacity-100 hover:bg-white/10 hover:text-paper"
                    >
                      <X className="size-3.5" />
                    </button>
                    <PlatformLogo id={entry.id} />
                  </Command.Item>
                );
              })}
              <Command.Item value="history:clear" onSelect={clearSearchHistory} className={cn(ITEM, "text-xs text-fog")}>
                <span className="flex w-7 justify-center">
                  <X className="size-3.5" />
                </span>
                {t("Clear the search history")}
              </Command.Item>
            </Command.Group>
          )}

          {shownFollows.length > 0 && (
            <Command.Group heading={typed ? t("Following") : t("Following, live now")} className={GROUP}>
              {shownFollows.map((f) => {
                const stream = snapshot.streams.get(keyOf(f));
                return (
                  <Command.Item
                    key={keyOf(f)}
                    value={`${FOLLOW_PREFIX}${f.name} ${keyOf(f)}`}
                    {...opens({ kind: "channel", id: keyOf(f), name: f.name, imageUrl: stream?.avatarUrl ?? f.avatarUrl })}
                    className={cn(ITEM, stream && LIVE_ITEM)}
                  >
                    <Avatar src={f.avatarUrl} name={f.name} size={AVATAR} live={!!stream} />
                    <RowText name={f.name} title={stream?.title} />
                    {stream && <LiveNow {...stream} />}
                    <PlatformLogo id={keyOf(f)} />
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}

          {shownWatched.length > 0 && (
            <Command.Group heading={t("Recently watched")} className={GROUP}>
              {shownWatched.map((r) => {
                const live = liveFound.get(keyOf(r)) ?? kickStreams.get(keyOf(r));
                return (
                  <Command.Item
                    key={keyOf(r)}
                    value={`${r.name} ${keyOf(r)}`}
                    {...opens({ kind: "channel", id: keyOf(r), name: r.name, imageUrl: r.avatarUrl })}
                    className={cn(ITEM, live && LIVE_ITEM)}
                  >
                    <Avatar src={r.avatarUrl} name={r.name} size={AVATAR} live={!!live} />
                    <RowText name={r.name} title={live?.title} />
                    {live && <LiveNow viewers={liveFound.get(keyOf(r))?.viewers ?? null} thumbnailUrl={live.thumbnailUrl} />}
                    <PlatformLogo id={keyOf(r)} />
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}

          {channels.length > 0 && (
            <Command.Group heading={t("Channels")} className={GROUP} forceMount>
              {channels.map((channel) => (
                <Command.Item
                  key={channel.key}
                  value={`channel:${channel.key}`}
                  forceMount
                  {...opens({ kind: "channel", id: channel.key, name: channel.name, imageUrl: channel.avatarUrl })}
                  className={cn(ITEM, channel.live && LIVE_ITEM)}
                >
                  <Avatar src={channel.avatarUrl} name={channel.name} size={AVATAR} live={channel.live} />
                  <RowText name={channel.name} title={channel.title} verified={channel.verified} />
                  {channel.live && <LiveNow {...channel} />}
                  <PlatformLogo id={channel.key} />
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {streams.length > 0 && (
            <Command.Group heading={t("Live now")} className={GROUP} forceMount>
              {streams.map((stream) => (
                <Command.Item
                  key={stream.slug}
                  value={`stream:${stream.slug}`}
                  forceMount
                  {...opens({ kind: "channel", id: keyOf(stream), name: stream.slug, imageUrl: null })}
                  className={cn(ITEM, LIVE_ITEM)}
                >
                  <Avatar src={null} name={stream.slug} size={AVATAR} live />
                  <RowText name={stream.slug} title={stream.title} />
                  <LiveNow viewers={null} thumbnailUrl={stream.thumbnailUrl} />
                  <PlatformLogo id={keyOf(stream)} />
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {categories.length > 0 && (
            <Command.Group heading={t("Categories")} className={GROUP} forceMount>
              {categories.map((category) => (
                <Command.Item
                  key={category.slug}
                  value={`category:${category.slug}`}
                  forceMount
                  {...opens({ kind: "category", id: category.slug, name: category.name, imageUrl: category.thumbnailUrl })}
                  className={cn(ITEM, "h-12")}
                >
                  <CategoryArt url={category.thumbnailUrl} />
                  <span className="flex-1 truncate">{category.name}</span>
                  <PlatformLogo id={category.slug} />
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

          <Command.Group heading={t("Go to")} className={GROUP}>
            <Command.Item value="home" data-tab-path={"/"} onSelect={() => go("/")} className={ITEM}>
              <Home className="size-4 text-fog" /> {t("Home")}
            </Command.Item>
            <Command.Item value="browse categories" data-tab-path={"/browse"} onSelect={() => go("/browse")} className={ITEM}>
              <Compass animateOnHover animateOnTap className="size-4 text-fog" /> {t("Browse")}
            </Command.Item>
            <Command.Item value="sidekick partners" data-tab-path={"/partners"} onSelect={() => go("/partners")} className={ITEM}>
              <MarkGlyph className="size-4 text-fog" /> {t("SideKick Partners")}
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

interface FoundChannel {
  key: string;
  slug: string;
  name: string;
  avatarUrl: string | null;
  live: boolean;
  /** Only Twitch's search says how many watch. */
  viewers: number | null;
  title: string | null;
  thumbnailUrl: string | null;
  verified: boolean;
}

const LIVE_ITEM = "h-14";

/** A channel's name, and under it what it streams right now. */
function RowText({ name, title, verified }: { name: string; title?: string | null; verified?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex items-center gap-1">
        <span className={cn("truncate", title && "text-paper")}>{name}</span>
        {verified && <BadgeCheck animateOnHover animateOnTap className="size-3.5 shrink-0 text-signal" aria-label={t("Verified")} />}
      </span>
      {title && <span className="truncate text-xs text-fog">{title}</span>}
    </span>
  );
}

/** How many watch (Kick's search does not say) and the picture of a stream that is on. */
function LiveNow({ viewers, thumbnailUrl }: { viewers: number | null; thumbnailUrl: string | null }) {
  return (
    <>
      {viewers !== null ? <ViewerCount viewers={viewers} /> : <span className="text-2xs font-semibold text-signal">{t("Live")}</span>}
      {thumbnailUrl && (
        <img
          src={thumbnailUrl}
          alt=""
          loading="lazy"
          draggable={false}
          className="h-10 w-[72px] shrink-0 rounded-md bg-raised object-cover"
        />
      )}
    </>
  );
}

/** At the end of every row, in one column: whose channel or category it is. */
function PlatformLogo({ id }: { id: string }) {
  const { platform } = parseChannelKey(id);
  const name = platform === "twitch" ? "Twitch" : "Kick";
  return (
    <span role="img" aria-label={name} title={name} className="flex w-4 shrink-0 justify-center">
      {platform === "twitch" ? (
        <SocialIcon platform="twitch" className="size-4 text-[#a970ff]" />
      ) : (
        <KickMark className="h-3.5 w-auto fill-[#53fc18]" />
      )}
    </span>
  );
}

function CategoryArt({ url }: { url: string | null }) {
  return (
    <span className="mx-0.5 h-8 w-6 shrink-0 overflow-hidden rounded bg-raised">
      {url && <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-cover" />}
    </span>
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
