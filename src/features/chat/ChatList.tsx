import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { CornerDownRight, MessagesSquare, Reply } from "lucide-react";
import { ArrowDown } from "@/components/animate-ui/icons/arrow-down";
import { X } from "@/components/animate-ui/icons/x";
import { formatClock } from "@/lib/format";
import type { ChatMessage } from "@/kick/types";
import { partsToText } from "@/kick/unofficial/chatPayloads";
import { useSession } from "@/features/auth/session";
import { EmoteHighQualityContext, EmotePicture, emoteNamesAt, useEmoteTooltip } from "@/features/emotes/EmoteImage";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { useUi } from "@/app/ui";
import { useSettings } from "@/features/settings/settings";
import { useHiddenModActions, useModQuickActions } from "./modPrefs";
import { predictionPicks, type ChatBuffer } from "./chatBuffer";
import { KicksRow } from "./KicksRow";
import { RewardRow } from "./RewardRow";
import { RaidRow } from "./RaidRow";
import { EmoteChangeRow } from "./EmoteChangeRow";
import { ModActionRow, PUBLIC_TYPES, useModActionFeed } from "./ModActionRow";
import { categoryOf } from "@/features/moddash/ModActions";
import { clearUserCardRequest, useUserCardRequest } from "./userCardBus";
import { SubRow } from "./SubRow";
import { ChatMessageRow, ChatRowConfigContext, useChatRowConfig, type RowHighlights } from "./ChatMessageRow";
import type { Combo } from "./chatSignals";
import type { Emote } from "@/kick/emotes";
import { insertEmotesIntoComposer, startReply } from "./composerBus";
import { replyCounts, threadOf } from "./threads";
import { UserCard } from "./UserCard";
import type { RowModeration } from "./MessageModActions";
import { useQuery } from "@tanstack/react-query";
import { listBans } from "@/kick/unofficial/modTools";
import { useModeration } from "./useModeration";
import { useChatEffects, type Flyer } from "./useChatEffects";
import { useRowHighlights } from "./rowHighlights";
import type { ChatListView } from "@/features/sidechat/sideChatView";
import { t, tn } from "@/i18n";
import { isMainWindow } from "@/app/openInApp";
import { openInTab } from "@/features/tabs/tabs";
import { channelHref, channelKey, parseChannelKey, type Platform } from "@/lib/channelKey";
import { openChannelInApp } from "./ChannelLinkCard";

/** Within this distance of the bottom, the list counts as "following live". */
const PIN_THRESHOLD_PX = 40;
/** "Back to live chat" glide: longer for longer distances, within these bounds. */
const GLIDE_MIN_MS = 250;
const GLIDE_MAX_MS = 600;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// rem, so the text size setting scales chat too.
const FONT_SIZE = { small: "0.75rem", medium: "0.8125rem", large: "0.9375rem" } as const;

/**
 * Bottom-pinned list. When the user scrolls up, chat pauses in place (the
 * buffer retains more history) and a pill offers to jump back to live.
 * Names open a user card; emote combos show a counter and flying emotes.
 */
/** The chatter whose name (or @mention) is under the pointer. */
const chatUserAt = (target: EventTarget) =>
  (target instanceof Element && target.closest<HTMLElement>("[data-chat-user]")?.dataset.chatUser) || null;

export function ChatList({ slug, buffer, view }: { slug: string; buffer: ChatBuffer; view?: ChatListView }) {
  const { messages, outbox, received, prediction } = useSyncExternalStore(buffer.subscribe, buffer.getSnapshot);
  // Big Picture keeps its own choices, so changing them there never touches the normal chat.
  const bp = useUi((s) => s.bigPicture);
  const timestampSetting = useSettings((s) => (bp ? s.bigPictureChatTimestamps : s.chatTimestamps));
  // SideChat brings its own choices (see features/sidechat), so it never touches the normal chat's.
  const showTimestamp = view ? view.timestamps : timestampSetting;
  const kicksSetting = useSettings((s) => (bp ? s.bigPictureChatKicks : s.kicksInChat));
  const showKicks = view ? view.kicks : kicksSetting;
  const showDeleted = useSettings((s) => (bp ? s.bigPictureChatDeleted : s.showDeletedMessages));
  const fontSize = useSettings((s) => s.chatFontSize);
  const outerEmoteHq = useContext(EmoteHighQualityContext);
  const settingsEmoteHq = useSettings((s) => s.emoteHighQuality);
  const emoteHighQuality = outerEmoteHq ?? settingsEmoteHq;
  const rowConfig = useChatRowConfig();
  const platform = parseChannelKey(slug).platform;
  const baseHighlights = useRowHighlights();
  const highlights = useMemo(
    () => (view && !view.mentions ? { ...baseHighlights, mentionName: null } : baseHighlights),
    [baseHighlights, view?.mentions],
  );
  const myName = useSession((s) => s.user?.name ?? null);
  const myId = useSession((s) => s.user?.id ?? null);
  const picks = useMemo(() => predictionPicks(prediction, myId), [prediction, myId]);
  const { words } = useCatalog();
  const tooltip = useEmoteTooltip();
  const effects = useChatEffects(
    buffer,
    words,
    myName,
    view ? view.sounds : true,
    view ? view.combos : true,
    view ? view.flyingEmotes : true,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const [receivedAtPause, setReceivedAtPause] = useState(0);
  const [card, setCard] = useState<{ username: string; anchor: DOMRect } | null>(null);
  const [threadOpenFor, setThreadOpenFor] = useState<string | null>(null);
  const counts = useMemo(() => replyCounts(messages), [messages]);
  const canReply = myName !== null;

  // One object for every row (rows are memoised): callbacks read the latest moderation state.
  const moderation = useModeration(slug);
  const quickActions = useModQuickActions();
  const hiddenModActions = useHiddenModActions();
  useModActionFeed(slug, buffer, moderation.can, hiddenModActions);
  const moderationRef = useRef(moderation);
  moderationRef.current = moderation;
  // Who is banned or timed out, so a row offers what fits; it also changes when another moderator acts.
  const bans = useQuery({
    queryKey: ["channel-bans", slug],
    queryFn: () => listBans(slug),
    enabled: moderation.can && quickActions,
    staleTime: 15_000,
    refetchInterval: 30_000,
  }).data;
  const rowModeration = useMemo<RowModeration | undefined>(() => {
    if (!moderation.can || !quickActions) return undefined;
    const banned = new Map((bans ?? []).map((b) => [b.id, b]));
    const target = (m: ChatMessage) => ({ id: m.sender.id, username: m.sender.username });
    return {
      allows: (sender) => moderationRef.current.canModerate({ id: sender.id, username: sender.username }, sender.roles),
      own: (sender) => sender.username.toLowerCase() === useSession.getState().user?.name.toLowerCase(),
      canPin: (m) => m.source !== undefined,
      pin: (m) => void moderationRef.current.pin(m),
      timeout: (m, minutes) => void moderationRef.current.timeout(target(m), minutes),
      ban: (m) => void moderationRef.current.ban(target(m)),
      punishmentOf: (sender) => {
        const ban = banned.get(sender.id);
        if (!ban) return null;
        if (ban.permanent) return "ban";
        return (ban.expiresAt ?? 0) > Date.now() ? "timeout" : null;
      },
      lift: (m, kind) => void moderationRef.current.unban(target(m), kind),
      remove: (m) => void moderationRef.current.remove(m.id),
    };
  }, [moderation.can, quickActions, bans]);

  // `/user name` in the composer: open that chatter's card, from the lower middle of the chat.
  const cardRequest = useUserCardRequest((r) => r.request);
  useEffect(() => {
    const box = rootRef.current?.getBoundingClientRect();
    if (!cardRequest || !box) return;
    setCard({ username: cardRequest.username, anchor: cardRequest.anchor ?? new DOMRect(box.left + box.width / 2, box.bottom - 8, 0, 0) });
    clearUserCardRequest();
  }, [cardRequest]);

  const openCard = useCallback((username: string, anchor: HTMLElement) => {
    setCard({ username, anchor: anchor.getBoundingClientRect() });
  }, []);
  const closeCard = useCallback(() => setCard(null), []);
  const closeThread = useCallback(() => setThreadOpenFor(null), []);

  // While Shift is held, a message that Shift+click replies to shows the pointer; while Ctrl is held, one that Ctrl+click copies shows the
  // copy cursor (see index.css).
  useEffect(() => {
    const set = (key: "shift" | "ctrl", held: boolean) => document.body.classList.toggle(`${key}-held`, held);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Shift") set("shift", event.type === "keydown");
      else if (event.key === "Control") set("ctrl", event.type === "keydown");
    };
    const release = () => {
      set("shift", false);
      set("ctrl", false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", release);
      release();
    };
  }, []);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el && el.scrollTop < el.scrollHeight - el.clientHeight - 1) el.scrollTop = el.scrollHeight;
  };

  useLayoutEffect(() => {
    if (pinned) scrollToBottom();
  }, [messages, outbox, pinned]);

  // Re-stick when the panel is resized and rows re-wrap, and when the messages grow after they were placed: emotes, badges and
  // pictures load a moment after their row is drawn and make it taller, which would leave the end of chat just out of view.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !pinned) return;
    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(el);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [pinned]);

  const setFollowing = (follow: boolean) => {
    setPinned(follow);
    buffer.setPaused(!follow);
    if (!follow) setReceivedAtPause(received);
  };

  // "Back to live chat": glide down instead of jumping. Chat stays paused until
  // the glide arrives (resuming trims old rows, which would shift the view mid-way).
  const glide = useRef<number | null>(null);
  const stopGlide = () => {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
  };
  useEffect(() => stopGlide, []);
  const backToLive = () => {
    const el = scrollRef.current;
    stopGlide();
    if (!el || reducedMotion.matches) {
      setFollowing(true);
      return;
    }
    const from = el.scrollTop;
    const distance = el.scrollHeight - el.clientHeight - from;
    const duration = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, GLIDE_MIN_MS + distance * 0.15));
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      // The bottom moves while messages arrive: aim at where it is now.
      const bottom = el.scrollHeight - el.clientHeight;
      el.scrollTop = from + (bottom - from) * eased;
      if (t < 1) glide.current = requestAnimationFrame(step);
      else {
        glide.current = null;
        setFollowing(true);
      }
    };
    glide.current = requestAnimationFrame(step);
  };

  const lastScrollTop = useRef(0);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || glide.current !== null) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_THRESHOLD_PX;
    const movedUp = el.scrollTop < lastScrollTop.current;
    lastScrollTop.current = el.scrollTop;
    // A picture or GIF that loaded since the last stick made chat taller before this event ran: the reader didn't scroll, stay stuck.
    if (pinned && !atBottom && !movedUp) return scrollToBottom();
    if (atBottom !== pinned) setFollowing(atBottom);
  };

  // Sending while scrolled up reading: show the message you just sent.
  const sentJustNow = outbox.length > 0;
  useEffect(() => {
    if (sentJustNow && !pinned) backToLive();
    // Only a new own message should do this.
  }, [sentJustNow]);

  const unseen = pinned ? 0 : received - receivedAtPause;

  return (
    <div
      ref={rootRef}
      className="relative min-h-0 flex-1 [container-type:size]"
      style={{ fontSize: view?.fontSize ?? FONT_SIZE[fontSize] }}
    >
      <FlyingEmotes flyers={effects.flyers} onLanded={effects.landed} />
      <div
        ref={scrollRef}
        onScroll={() => {
          onScroll();
          tooltip.onMouseLeave(); // The emote under the tooltip moved away.
        }}
        onMouseOver={tooltip.onMouseOver}
        onMouseLeave={tooltip.onMouseLeave}
        onClick={(event) => {
          // A click on an emote puts it into the message box; selecting text across one doesn't.
          const names = emoteNamesAt(event.target);
          if (names.length > 0 && window.getSelection()?.isCollapsed !== false) insertEmotesIntoComposer(names);
        }}
        // A middle click on a name (or an @mention) opens their channel in a new panel; its press would start auto-scrolling.
        onMouseDown={(event) => event.button === 1 && chatUserAt(event.target) && event.preventDefault()}
        onAuxClick={(event) => {
          const user = event.button === 1 && chatUserAt(event.target);
          if (!user) return;
          event.preventDefault();
          const key =
            parseChannelKey(slug).platform === "twitch" ? channelKey("twitch", user.toLowerCase()) : user.toLowerCase().replace(/_/g, "-");
          // Panels live in the main window; elsewhere it opens there as usual.
          if (isMainWindow()) openInTab(channelHref(key));
          else openChannelInApp(key);
        }}
        // Scrolling by hand takes over from a glide.
        // Own glide to the newest message; Lenis would fight it.
        data-lenis-prevent
        onWheel={stopGlide}
        onPointerDown={stopGlide}
        className="relative h-full overflow-y-auto [&_[data-emote]]:cursor-pointer pt-5 pb-2 [overflow-anchor:none] [mask-image:linear-gradient(to_bottom,transparent,black_20px)] [scrollbar-color:transparent_transparent] transition-[scrollbar-color] duration-300 group-hover/chat:[scrollbar-color:var(--color-seam-strong)_transparent]"
        style={{ lineHeight: "var(--sc-leading, 1.5)" }}
        role="log"
        aria-live="off"
      >
        <ChatRowConfigContext.Provider value={rowConfig}>
          <EmoteHighQualityContext.Provider value={emoteHighQuality}>
            <div ref={contentRef}>
              {messages.length === 0 && <p className="px-3 py-2 text-xs text-fog">{t("Waiting for messages…")}</p>}
              {messages.map((message) =>
                view &&
                ((!view.notices && message.sub) ||
                  (!view.rewards && message.reward) ||
                  (view.hideBots && message.sender.roles.some((r) => r.type === "bot"))) ? null : message.emoteChange ? (
                  <EmoteChangeRow key={message.id} message={message} showTimestamp={showTimestamp} />
                ) : message.modAction ? (
                  (moderation.can || PUBLIC_TYPES.has(message.modAction.type)) &&
                  !hiddenModActions.includes(categoryOf(message.modAction.type) ?? "") ? (
                    <ModActionRow
                      key={message.id}
                      message={message}
                      showTimestamp={showTimestamp}
                      slug={slug}
                      anonymous={!moderation.can}
                    />
                  ) : null
                ) : message.kicks ? (
                  showKicks ? (
                    <KicksRow key={message.id} message={message} showTimestamp={showTimestamp} words={words} />
                  ) : null
                ) : message.raid ? (
                  <RaidRow key={message.id} message={message} showTimestamp={showTimestamp} />
                ) : message.sub ? (
                  <SubRow key={message.id} message={message} showTimestamp={showTimestamp} words={words} />
                ) : message.reward ? (
                  <RewardRow key={message.id} message={message} showTimestamp={showTimestamp} words={words} />
                ) : (
                  <ChatMessageRow
                    key={message.id}
                    platform={platform}
                    message={message}
                    showTimestamp={showTimestamp}
                    words={words}
                    highlights={highlights}
                    onUserClick={openCard}
                    onReply={canReply ? replyTo : undefined}
                    onOpenThread={setThreadOpenFor}
                    replyCount={counts.get(message.id)}
                    moderation={rowModeration}
                    showDeleted={showDeleted}
                    badges={view?.badges ?? true}
                    pick={picks.get(message.sender.id)}
                  />
                ),
              )}
              {outbox.map((message) => (
                // Ours, sent but not echoed by Kick yet: they wait here, below the newest message, and join the chat in their real place.
                <ChatMessageRow
                  key={message.id}
                  platform={platform}
                  message={message}
                  showTimestamp={showTimestamp}
                  words={words}
                  highlights={highlights}
                  onUserClick={openCard}
                  badges={view?.badges ?? true}
                  pick={picks.get(message.sender.id)}
                />
              ))}
            </div>
          </EmoteHighQualityContext.Provider>
        </ChatRowConfigContext.Provider>
      </div>
      {effects.combo && <ComboPill combo={effects.combo} />}
      {!pinned && (
        <button
          type="button"
          onClick={backToLive}
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-signal px-3 py-1.5 text-xs font-semibold text-signal-ink shadow-[var(--shadow-pop)] transition-colors hover:bg-signal-hover motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
        >
          <ArrowDown animateOnHover animateOnTap className="size-3.5" />
          {unseen > 0 ? t("{v1} new messages", { v1: unseen > 999 ? "999+" : unseen }) : t("Back to live chat")}
        </button>
      )}
      {threadOpenFor && (
        <ThreadPanel
          anchor={rootRef}
          fontSize={FONT_SIZE[fontSize]}
          messages={messages}
          messageId={threadOpenFor}
          platform={platform}
          showTimestamp={showTimestamp}
          words={words}
          highlights={highlights}
          onUserClick={openCard}
          onReply={canReply ? replyTo : undefined}
          onClose={closeThread}
        />
      )}
      {tooltip.tooltip}
      {card && <UserCard slug={slug} username={card.username} anchor={card.anchor} messages={messages} onClose={closeCard} />}
    </div>
  );
}

function replyTo(message: ChatMessage): void {
  startReply({ messageId: message.id, username: message.sender.username, text: partsToText(message.parts).slice(0, 200) });
}

const THREAD_WIDTH = 360;
const THREAD_GAP = 12;

/**
 * Where the conversation window sits: left of the chat, at the bottom of the app window. A chat that fills its window (SideChat, the chat
 * pop-out) has no room beside it, so the conversation goes over the chat, along its bottom edge.
 */
function useBesideBox(anchor: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState<{ right: number; bottom: number; width: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const el = anchor.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.left - 2 * THREAD_GAP < 260) {
        setBox({
          right: window.innerWidth - r.right + THREAD_GAP,
          bottom: window.innerHeight - r.bottom + THREAD_GAP,
          width: Math.max(220, r.width - 2 * THREAD_GAP),
          maxHeight: Math.max(200, r.height - 2 * THREAD_GAP),
        });
        return;
      }
      setBox({
        right: window.innerWidth - r.left + THREAD_GAP,
        bottom: THREAD_GAP,
        width: Math.max(260, Math.min(THREAD_WIDTH, r.left - 2 * THREAD_GAP)),
        maxHeight: Math.max(220, Math.min(window.innerHeight - r.top - 2 * THREAD_GAP, 560)),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [anchor]);
  return box;
}

/**
 * One conversation in a window beside the chat (over the video): the first
 * message and every reply to it or to its replies, live. Chat stays visible.
 */
export function ThreadPanel({
  anchor,
  fontSize,
  messages,
  messageId,
  platform,
  showTimestamp,
  words,
  highlights,
  onUserClick,
  onReply,
  onClose,
}: {
  anchor: RefObject<HTMLElement | null>;
  fontSize: string;
  messages: readonly ChatMessage[];
  messageId: string;
  platform: Platform;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
  highlights: RowHighlights;
  onUserClick(username: string, anchor: HTMLElement): void;
  onReply?(message: ChatMessage): void;
  onClose(): void;
}) {
  // Keep the thread found at open: it survives its first message leaving chat.
  const [rootId, setRootId] = useState<string | null>(null);
  const found = useMemo(() => {
    const byStart = threadOf(messages, messageId);
    if (byStart || !rootId) return byStart;
    return threadOf(messages, messages.find((m) => m.replyTo?.id === rootId)?.id ?? "");
  }, [messages, messageId, rootId]);
  useEffect(() => {
    if (found) setRootId(found.rootId);
  }, [found]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const replyCount = found?.replies.length ?? 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Esc in the message box cancels a reply there instead.
      if (event.key === "Escape" && !(event.target instanceof HTMLElement && event.target.isContentEditable)) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const last = found?.replies[found.replies.length - 1] ?? found?.root ?? null;
  const people = useMemo(() => {
    if (!found) return 0;
    const names = new Set(found.replies.map((m) => m.sender.username.toLowerCase()));
    if (found.root) names.add(found.root.sender.username.toLowerCase());
    return names.size;
  }, [found]);
  const box = useBesideBox(anchor);
  const placed = box !== null;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [replyCount, placed]);
  if (!box) return null;

  return createPortal(
    <section
      aria-label={t("Conversation")}
      className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
      style={{ right: box.right, bottom: box.bottom, width: box.width, maxHeight: box.maxHeight, fontSize }}
    >
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-seam px-3.5">
        <span className="flex size-7 items-center justify-center rounded-lg bg-raised text-mist">
          <MessagesSquare className="size-4" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <h3 className="text-[0.8125rem] font-semibold text-paper">{t("Conversation")}</h3>
          {found && (
            <p className="text-2xs text-fog tabular">
              {tn(replyCount, "{count} reply", "{count} replies")} · {tn(people, "{count} person", "{count} people")}
              {found.root && (
                <>
                  {" "}
                  {t("· started")} {formatClock(found.root.createdAt)}
                </>
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close conversation")}
          title={t("Back to chat (Esc)")}
          className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
        >
          <X animateOnHover animateOnTap className="size-4" />
        </button>
      </header>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-2.5" style={{ lineHeight: 1.5 }}>
        {!found ? (
          <p className="px-4 py-2 text-xs text-fog">{t("This conversation is no longer in chat.")}</p>
        ) : (
          <>
            {/* The message that started it, set apart. */}
            {found.root ? (
              <div className="mx-2.5 overflow-hidden rounded-xl bg-raised/60 py-1 ring-1 ring-white/[0.04] [&>div]:hover:bg-transparent">
                <ChatMessageRow
                  platform={platform}
                  message={found.root}
                  showTimestamp={showTimestamp}
                  words={words}
                  highlights={highlights}
                  onUserClick={onUserClick}
                  onReply={onReply}
                  badges={false}
                />
              </div>
            ) : (
              found.rootQuote && (
                <p className="mx-2.5 rounded-xl bg-raised/60 px-3.5 py-2 text-xs text-mist ring-1 ring-white/[0.04]">
                  <span className="font-semibold text-paper">@{found.rootQuote.username}</span> {found.rootQuote.text}
                </p>
              )
            )}
            {/* Replies hang off it on a thread line; a quote only shows when it isn't the message just above. */}
            {found.replies.length > 0 && (
              <div className="relative mt-1 ml-5 border-l-2 border-seam pt-1">
                {found.replies.map((message, i) => {
                  const above = i === 0 ? found.rootId : found.replies[i - 1]?.id;
                  const target = message.replyTo?.id;
                  return (
                    <div key={message.id} className="relative">
                      <CornerDownRight className="absolute top-[0.45em] -left-[3px] size-3 text-seam-strong" aria-hidden />
                      <ChatMessageRow
                        platform={platform}
                        message={message}
                        showTimestamp={showTimestamp}
                        words={words}
                        highlights={highlights}
                        onUserClick={onUserClick}
                        onReply={onReply}
                        quoteHiddenFor={target && (target === above || target === found.rootId) ? target : undefined}
                        badges={false}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      {onReply && last && (
        <div className="shrink-0 border-t border-seam p-2.5">
          <button
            type="button"
            onClick={() => onReply(last)}
            className="group/reply flex h-9 w-full items-center gap-2 rounded-lg bg-ink/60 px-3 text-left text-xs text-fog ring-1 ring-seam transition-colors hover:text-mist hover:ring-signal-line"
          >
            <Reply className="size-3.5 shrink-0 transition-colors group-hover/reply:text-signal" />
            <span className="truncate">
              {t("Reply to")} <span className="font-medium text-mist">{last.sender.username}</span>…
            </span>
          </button>
        </div>
      )}
    </section>,
    document.body,
  );
}

/** "KEKW ×7 combo" at the top of chat; the count bumps on every new sender. */
export function ComboPill({ combo }: { combo: Combo }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-seam-strong bg-graphite/95 py-1 pr-3 pl-1.5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
    >
      <EmotePicture url={combo.emote.url} alt={combo.emote.name} className="h-6 w-auto" />
      <span
        key={combo.count}
        className="font-mono text-sm font-bold text-signal tabular motion-safe:animate-[combo-bump_220ms_var(--ease-out-quick)]"
      >
        ×{combo.count}
      </span>
      <span className="text-2xs font-semibold tracking-wide text-mist uppercase">{t("combo")}</span>
    </div>
  );
}

/** Copies of a combo's emote rising through chat, faint, never in the way. */
function FlyingEmotes({ flyers, onLanded }: { flyers: readonly Flyer[]; onLanded(id: number): void }) {
  if (flyers.length === 0) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
      {flyers.map((f) => (
        <span
          key={f.id}
          onAnimationEnd={(e) => e.target === e.currentTarget && onLanded(f.id)}
          className="absolute bottom-0 opacity-0 [animation-fill-mode:forwards]"
          style={{ left: `${f.left}%`, height: f.size, animation: `fly-up ${f.durationMs}ms ease-out forwards` }}
        >
          <EmotePicture url={f.url} alt="" className="block h-full w-auto" />
        </span>
      ))}
    </div>
  );
}
