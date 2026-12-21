import { useEffect, useMemo, useRef, useState } from "react";
import { TwitchChatInput, useTwitchChat } from "@/features/chat/TwitchChatPanel";
import { parseChannelKey } from "@/lib/channelKey";
import { create } from "zustand";
import { cn } from "@/lib/cn";
import { addressesUser, type EmoteCatalog } from "@/kick/emotes";
import { partsToText } from "@/kick/unofficial/chatPayloads";
import { EmoteText } from "@/features/emotes/EmoteText";
import { useChannel } from "@/features/channel/useChannel";
import { EmoteCatalogContext, useEmoteCatalog } from "@/features/emotes/useEmoteCatalog";
import type { ChatBuffer } from "@/features/chat/chatBuffer";
import { ChatInput } from "@/features/chat/ChatInput";
import { usePublishLiveChat } from "@/features/chat/liveChat";
import { useChat } from "@/features/chat/useChat";
import { playSound } from "@/features/chat/chatSounds";
import { useSession } from "@/features/auth/session";
import { useSettings } from "@/features/settings/settings";
import { EyeOff, GripHorizontal, MoveDiagonal } from "lucide-react";
import { OverlaySettings } from "./OverlaySettings";
import { overlayOf, setOverlay, setTarget, useMulti, type OverlayPlace } from "./multiStore";
import { t } from "@/i18n";

/** One colour per place in the grid, so a stream keeps its colour in the merged chat, the tiles and the target buttons. */
// The first is the theme's accent (a CSS variable, so it follows a theme change without a re-render).
const COLORS = ["var(--color-signal)", "#ffb86b", "#7cc4ff", "#d59cff"] as const;

export function streamColor(slugs: readonly string[], slug: string): string {
  return COLORS[Math.max(0, slugs.indexOf(slug)) % COLORS.length] as string;
}

interface Feed {
  buffer: ChatBuffer;
  catalog: EmoteCatalog;
}

/** The open chats, by slug: every stream's socket is opened once and read by the overlay and the message box. */
const useFeeds = create<{ feeds: Readonly<Record<string, Feed>> }>(() => ({ feeds: {} }));

/** The buffer of a stream's open chat; `null` until it is connected, so a panel handed it knows to wait. */
export function useFeedBuffer(slug: string | null): ChatBuffer | null {
  return useFeeds((s) => (slug ? (s.feeds[slug]?.buffer ?? null) : null));
}

/** Opens one stream's chat (nothing is drawn). */
export function ChatFeed({ slug }: { slug: string }) {
  const { buffer } = useChat(slug);
  const { identity } = useChannel(slug);
  const catalog = useEmoteCatalog(slug, identity?.userId ?? null, buffer);
  useEffect(() => {
    if (!buffer) return;
    useFeeds.setState((s) => ({ feeds: { ...s.feeds, [slug]: { buffer, catalog } } }));
  }, [slug, buffer, catalog]);
  useEffect(
    () => () =>
      useFeeds.setState((s) => {
        const { [slug]: _gone, ...rest } = s.feeds;
        return { feeds: rest };
      }),
    [slug],
  );
  return null;
}

export interface TabAlert {
  /** Messages that address the viewer, from others, since the stream's chat was last the open tab. */
  mentions: number;
}

const useAlerts = create<{ alerts: Readonly<Record<string, TabAlert>> }>(() => ({ alerts: {} }));

export function useTabAlert(slug: string): TabAlert | undefined {
  return useAlerts((s) => s.alerts[slug]);
}

function clearAlert(slug: string): void {
  useAlerts.setState((s) => {
    if (!s.alerts[slug]) return s;
    const { [slug]: _gone, ...rest } = s.alerts;
    return { alerts: rest };
  });
}

/**
 * Counts the mentions of the viewer that arrive in the chats that are not the open tab, and dings for them as the open chat does. Other
 * messages are not counted. Opening a tab clears its count. The open chat's own panel already dings for it, so it is left out here.
 */
export function useTabAlerts(slugs: readonly string[], active: string | null): void {
  const feeds = useFeeds((s) => s.feeds);
  const me = useSession((s) => s.user?.name ?? null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const mine = me?.toLowerCase() ?? null;
    const unsubscribe = slugs.flatMap((slug) => {
      const feed = feeds[slug];
      if (!feed) return [];
      let last = feed.buffer.getSnapshot().received;
      return [
        feed.buffer.subscribe(() => {
          const snapshot = feed.buffer.getSnapshot();
          const fresh = snapshot.received - last;
          last = snapshot.received;
          if (fresh <= 0 || slug === activeRef.current) return;
          if (mine === null) return;
          let mentions = 0;
          for (const message of snapshot.messages.slice(-fresh)) {
            if (message.sender.username.toLowerCase() !== mine && addressesUser(message, mine)) mentions += 1;
          }
          if (mentions === 0) return;
          useAlerts.setState((s) => ({ alerts: { ...s.alerts, [slug]: { mentions: (s.alerts[slug]?.mentions ?? 0) + mentions } } }));
          const settings = useSettings.getState();
          if (settings.mentionSound) playSound(settings.mentionSoundId, settings.mentionVolume);
        }),
      ];
    });
    return () => unsubscribe.forEach((u) => u());
  }, [feeds, slugs, me]);

  useEffect(() => {
    if (active) clearAlert(active);
  }, [active]);
  // A stream taken out of the grid takes its count with it.
  useEffect(() => {
    for (const slug of Object.keys(useAlerts.getState().alerts)) if (!slugs.includes(slug)) clearAlert(slug);
  }, [slugs]);
}

/** Re-renders when any of the buffers changes, at most once a frame. */
function useBuffersTick(slugs: readonly string[]): number {
  const feeds = useFeeds((s) => s.feeds);
  const [tick, setTick] = useState(0);
  const key = slugs.join("\0");
  useEffect(() => {
    let frame = 0;
    const bump = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setTick((t) => t + 1);
      });
    };
    const list = key ? key.split("\0") : [];
    const unsubscribe = list.flatMap((slug) => (feeds[slug] ? [feeds[slug].buffer.subscribe(bump)] : []));
    // Messages that came in between the render and this subscription.
    bump();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe.forEach((u) => u());
    };
  }, [feeds, key]);
  return tick;
}

const OVERLAY_TEXT = { small: "0.75rem", medium: "0.875rem", large: "1rem" } as const;

/** A stream's latest messages over its picture: a few lines, each leaving after a while (the viewer sets both). They do not take clicks. */
export function OverlayChat({ slug }: { slug: string }) {
  const feed = useFeeds((s) => s.feeds[slug]);
  const slugList = useMemo(() => [slug], [slug]);
  const tick = useBuffersTick(slugList);
  const look = useMulti((s) => s.overlayStyle);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 2_000);
    return () => clearInterval(timer);
  }, []);
  const shown = useMemo(() => {
    if (!feed) return [];
    const snapshot = feed.buffer.getSnapshot();
    const maxAge = look.seconds * 1000;
    const recent = snapshot.messages.filter((m) => (maxAge === 0 || now - m.createdAt < maxAge) && !m.deleted).slice(-look.lines);
    return [...recent, ...snapshot.outbox].slice(-look.lines);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed, now, tick, look.lines, look.seconds]);
  const saved = useMulti((s) => overlayOf(s, slug));
  // While dragging the box follows the pointer; it is saved when the pointer lets go.
  const [draft, setDraft] = useState<OverlayPlace | null>(null);
  const drag = useRef<{ mode: "move" | "size"; x: number; y: number; width: number; height: number; from: OverlayPlace } | null>(null);
  const place = draft ?? saved;
  if (place.hidden) return null;

  const start = (mode: "move" | "size") => (event: React.PointerEvent<HTMLElement>) => {
    const tile = (event.currentTarget.closest("[data-overlay-box]") as HTMLElement | null)?.offsetParent?.getBoundingClientRect();
    if (!tile) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { mode, x: event.clientX, y: event.clientY, width: tile.width, height: tile.height, from: place };
  };
  const move = (event: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (event.clientX - d.x) / d.width;
    const dy = (event.clientY - d.y) / d.height;
    // The box hangs from its bottom edge: pulling the size grip right widens it, pulling it up makes it taller.
    const w = d.mode === "size" ? Math.min(1 - d.from.x, Math.max(0.15, d.from.w + dx)) : d.from.w;
    const h = d.mode === "size" ? Math.min(1 - d.from.y, Math.max(0.1, d.from.h - dy)) : d.from.h;
    const x = d.mode === "move" ? Math.min(1 - w, Math.max(0, d.from.x + dx)) : d.from.x;
    const y = d.mode === "move" ? Math.min(1 - h, Math.max(0, d.from.y - dy)) : d.from.y;
    setDraft({ ...d.from, x, y, w, h });
  };
  const end = () => {
    if (drag.current && draft) setOverlay(slug, draft);
    drag.current = null;
    setDraft(null);
  };
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };
  const dragging = draft !== null;

  if (!feed) return null;
  return (
    <div
      data-overlay-box
      className={cn("pointer-events-none absolute flex flex-col gap-1 rounded-lg", dragging && "ring-1 ring-signal-line")}
      style={{ left: `${place.x * 100}%`, bottom: `${place.y * 100}%`, width: `${place.w * 100}%`, height: `${place.h * 100}%` }}
    >
      {/* Shown while the pointer is over the tile: a grip to move the box, its look, a button to hide it and a grip for its size. No
          backdrop filter here: it would trap the settings panel (position: fixed) inside the tile, which clips it. */}
      <div
        className={cn(
          "pointer-events-auto flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-black/80 px-1 text-2xs text-mist ring-1 ring-white/10 transition-opacity duration-150",
          dragging ? "opacity-100" : "opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100",
        )}
      >
        <button
          type="button"
          aria-label={t("Move chat")}
          title={t("Drag to move the chat")}
          onPointerDown={start("move")}
          {...handlers}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1 rounded px-1 hover:text-paper",
            dragging ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <GripHorizontal className="size-3.5 shrink-0" />
          <span className="truncate">{t("Chat")}</span>
        </button>
        <OverlaySettings small />
        <button
          type="button"
          aria-label={t("Hide chat")}
          title={t("Hide chat")}
          onClick={() => setOverlay(slug, { hidden: true })}
          className="rounded p-1 hover:bg-white/10 hover:text-paper"
        >
          <EyeOff className="size-3.5" />
        </button>
        <span
          role="separator"
          aria-label={t("Resize chat")}
          title={t("Drag to resize: right for wider, up for taller")}
          onPointerDown={start("size")}
          {...handlers}
          className="cursor-nesw-resize rounded p-1 hover:bg-white/10 hover:text-paper"
        >
          <MoveDiagonal className="size-3.5" />
        </span>
      </div>
      {/* The newest message sits at the bottom; what does not fit the box is cut off at the top. */}
      <div className="flex min-h-0 flex-1 flex-col items-start justify-end gap-1 overflow-hidden">
        {shown.map((m) => (
          <p
            key={m.id}
            className={cn(
              "max-w-full rounded-lg px-2 py-0.5 leading-snug break-words text-paper",
              m.pending && !m.accepted && "opacity-60",
            )}
            // With little or no background a shadow keeps the text readable on a bright picture.
            style={{
              background: `rgba(0,0,0,${look.background})`,
              fontSize: OVERLAY_TEXT[look.size],
              textShadow: look.background < 0.4 ? "0 1px 2px rgba(0,0,0,0.9), 0 0 4px rgba(0,0,0,0.7)" : undefined,
            }}
          >
            <b className="font-semibold" style={{ color: m.sender.color ?? undefined }}>
              {m.sender.username}
            </b>{" "}
            <EmoteText text={partsToText(m.parts)} catalog={feed.catalog} />
          </p>
        ))}
      </div>
    </div>
  );
}

/** The message box of the chosen stream (its own emotes, rules and cooldown), with buttons to change which stream it writes to. */
export function MultiChatInput({ slugs }: { slugs: readonly string[] }) {
  const target = useMulti((s) => s.target);
  const feeds = useFeeds((s) => s.feeds);
  const active = target && slugs.includes(target) ? target : (slugs[0] ?? null);
  return (
    <div className="flex flex-col">
      {slugs.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2">
          <span className="text-2xs text-fog">{t("Write to")}</span>
          {slugs.map((slug) => (
            <button
              key={slug}
              type="button"
              onClick={() => setTarget(slug)}
              aria-pressed={slug === active}
              className={cn(
                "rounded-md px-2 py-0.5 text-2xs font-semibold transition-colors",
                slug === active ? "text-ink" : "bg-raised text-mist hover:bg-hover hover:text-paper",
              )}
              style={slug === active ? { background: streamColor(slugs, slug) } : undefined}
            >
              {parseChannelKey(slug).slug}
            </button>
          ))}
        </div>
      )}
      {active && parseChannelKey(active).platform === "twitch" ? (
        <TwitchTargetInput key={active} login={parseChannelKey(active).slug} />
      ) : active && feeds[active] ? (
        <TargetInput key={active} slug={active} feed={feeds[active]} />
      ) : (
        <p className="px-4 py-3 text-xs text-fog">{t("Connecting to chat…")}</p>
      )}
    </div>
  );
}

/** Writing to a Twitch stream: its own connection, which only sends (the messages show in its tab or overlay). */
function TwitchTargetInput({ login }: { login: string }) {
  const { client, me } = useTwitchChat(login);
  return <TwitchChatInput client={client} signedIn={me !== null} />;
}

function TargetInput({ slug, feed }: { slug: string; feed: Feed }) {
  const { identity } = useChannel(slug);
  // The message box and the optimistic copy of what is sent live in the chat that is open for it.
  usePublishLiveChat(slug, feed.buffer, feed.catalog, null);
  return (
    <EmoteCatalogContext.Provider value={feed.catalog}>
      <ChatInput slug={slug} identity={identity} chatters={() => feed.buffer.getSnapshot().messages.map((m) => m.sender.username)} />
    </EmoteCatalogContext.Provider>
  );
}
