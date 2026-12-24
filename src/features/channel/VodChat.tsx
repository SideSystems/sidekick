import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ThreadPanel } from "@/features/chat/ChatList";
import { ChatMessageRow } from "@/features/chat/ChatMessageRow";
import { useRowHighlights } from "@/features/chat/rowHighlights";
import { SubscriberBadgesContext } from "@/features/chat/RoleBadges";
import { replyCounts } from "@/features/chat/threads";
import { UserCard } from "@/features/chat/UserCard";
import { useEmoteTooltip } from "@/features/emotes/EmoteImage";
import { EmoteCatalogContext, useEmoteCatalog } from "@/features/emotes/useEmoteCatalog";
import { useWebChannel } from "./useWebChannel";
import { useVodChat } from "./useVodChat";
import type { MediaPlayer } from "@/features/player/mediaPlayer";
import { videoClock, type ReplayClock } from "@/features/player/replayClock";
import type { SubscriberBadge } from "@/kick/subscriberBadges";
import { t } from "@/i18n";

const NO_BADGES: SubscriberBadge[] = [];
/** Within this distance of the bottom, new messages keep the list scrolled down. */
const STICK_PX = 60;
const FONT_SIZE = "0.8125rem";

/** The chat of a recording at the video's position, read only. Lives where the channel's chat does on the live page. */
export function VodChat({
  slug,
  userId,
  startedAt,
  media,
}: {
  slug: string;
  userId: number | null;
  startedAt: number | null;
  /** What plays the recording. */
  media: MediaPlayer | null;
}) {
  const web = useWebChannel(slug).data;
  const wallAt = useMemo(() => (startedAt === null || !media ? null : () => startedAt + media.currentTime * 1000), [startedAt, media]);
  const clock = useMemo(() => (media ? videoClock(media) : null), [media]);
  const catalog = useEmoteCatalog(slug, userId);

  return (
    <EmoteCatalogContext.Provider value={catalog}>
      <SubscriberBadgesContext.Provider value={web?.subscriberBadges ?? NO_BADGES}>
        <ReplayChat
          slug={slug}
          canMention={false}
          channelId={web?.channelId}
          wallAt={wallAt}
          clock={clock}
          empty={t("Chat from this moment of the recording appears here.")}
        />
      </SubscriberBadgesContext.Provider>
    </EmoteCatalogContext.Provider>
  );
}

/** The messages said at the video's moment, kept scrolled to the newest unless the reader scrolled up. Uses the emote catalog around it. */
export function ReplayChat({
  slug,
  canMention,
  channelId,
  wallAt,
  clock,
  empty,
}: {
  slug: string;
  /** False without a message box beside it. */
  canMention?: boolean;
  channelId: number | undefined;
  wallAt: (() => number | null) | null;
  /** What the replay follows: the recording's player, or the live player's engine clock. */
  clock: ReplayClock | null;
  empty: string;
}) {
  const messages = useVodChat(channelId, wallAt, clock);
  const catalog = useContext(EmoteCatalogContext);
  const highlights = useRowHighlights();
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const lastScrollTop = useRef(0);
  const tooltip = useEmoteTooltip();
  const [card, setCard] = useState<{ username: string; anchor: DOMRect } | null>(null);
  const [threadOpenFor, setThreadOpenFor] = useState<string | null>(null);
  const counts = useMemo(() => replyCounts(messages), [messages]);
  const openCard = useCallback(
    (username: string, anchor: HTMLElement) => setCard({ username, anchor: anchor.getBoundingClientRect() }),
    [],
  );
  const closeCard = useCallback(() => setCard(null), []);
  const closeThread = useCallback(() => setThreadOpenFor(null), []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stuck.current) {
      el.scrollTop = el.scrollHeight;
      lastScrollTop.current = el.scrollTop;
    }
  }, [messages]);

  return (
    <div
      ref={scroller}
      // Programmatic scrollTop pinning conflicts with Lenis nested smooth scroll (stale targetScroll jumps to top/middle on wheel).
      data-lenis-prevent
      onScroll={(e) => {
        const el = e.currentTarget;
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        const movedUp = el.scrollTop < lastScrollTop.current;
        lastScrollTop.current = el.scrollTop;
        if (stuck.current && !atBottom && !movedUp) {
          el.scrollTop = el.scrollHeight;
          lastScrollTop.current = el.scrollTop;
          return;
        }
        stuck.current = atBottom;
        tooltip.onMouseLeave(); // The emote under the tooltip moved away.
      }}
      onMouseOver={tooltip.onMouseOver}
      onMouseLeave={tooltip.onMouseLeave}
      role="log"
      aria-live="off"
      className="min-h-0 flex-1 overflow-y-auto pt-2 pb-2 [overflow-anchor:none]"
      style={{ fontSize: FONT_SIZE }}
    >
      {messages.length === 0 && <p className="px-4 py-2 text-xs text-fog">{empty}</p>}
      {messages.map((message) => (
        <ChatMessageRow
          key={message.id}
          message={message}
          showTimestamp={false}
          words={catalog.words}
          highlights={highlights}
          onUserClick={openCard}
          onOpenThread={setThreadOpenFor}
          replyCount={counts.get(message.id)}
        />
      ))}
      {threadOpenFor && (
        <ThreadPanel
          anchor={scroller}
          fontSize={FONT_SIZE}
          messages={messages}
          messageId={threadOpenFor}
          showTimestamp={false}
          words={catalog.words}
          highlights={highlights}
          onUserClick={openCard}
          onClose={closeThread}
        />
      )}
      {card && (
        <UserCard
          slug={slug}
          username={card.username}
          anchor={card.anchor}
          messages={messages}
          canMention={canMention}
          onClose={closeCard}
        />
      )}
      {tooltip.tooltip}
    </div>
  );
}
