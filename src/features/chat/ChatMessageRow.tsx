import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, CornerUpLeft, MessagesSquare, Star } from "lucide-react";
import { useClock } from "./clockFormat";
import { cn } from "@/lib/cn";
import { addressesUser, renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { partsToText } from "@/kick/unofficial/chatPayloads";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useUi } from "@/app/ui";
import { useSettings } from "@/features/settings/settings";
import { useModActionsPlace, useModShortcuts, useQuickTimeoutMinutes } from "./modPrefs";
import { bigPictureActive } from "@/features/bigpicture/bigPicture";
import { containsHighlight } from "./chatSignals";
import { muteChatter } from "./mutedUsers";
import { useChatterDecorWithFlags } from "./chatterDecor";
import type { FriendInfo } from "./chatPrefs";
import type { PredictionPick } from "./chatBuffer";
import { OUTCOME_COLORS } from "./PredictionBanner";
import { formatViewers } from "@/lib/format";
import { MessageModActions, type RowModeration } from "./MessageModActions";
import { RoleBadges } from "./RoleBadges";
import { SideKickBadges } from "@/features/badges/SideKickChatBadges";
import type { SideKickBadgePlatform } from "@/features/badges/sidekickBadges";
import { useSession } from "@/features/auth/session";
import { ChatClips, ChatImages, ChatText, messageClips, messageImages } from "./ChatLinks";
import { t, tn } from "@/i18n";

export interface RowHighlights {
  /** The viewer's username for mention highlighting; null when off. */
  mentionName: string | null;
  words: readonly string[];
  /** Lowercased friend usernames. */
  friends: readonly string[];
  /** Nicknames and notes, by lowercased username. */
  friendInfo: Readonly<Record<string, FriendInfo>>;
  friendStyle: "badge" | "highlight" | "both" | "stars";
}

/**
 * Untrusted content is rendered only as React text nodes and `<img>` with
 * URLs validated in the parsers. No HTML is ever injected; 7TV paints are
 * CSS built from numbers and a checked CDN URL.
 */
export interface ChatRowConfig {
  bp: boolean;
  smooth: boolean;
  myId: number | null;
  personalOn: boolean;
  shortcutsOn: boolean;
  quickMinutes: number;
  actionsPlace: ReturnType<typeof useModActionsPlace>;
  clock: ReturnType<typeof useClock>;
  sevenTvCosmetics: boolean;
}

export const ChatRowConfigContext = createContext<ChatRowConfig | null>(null);

/** Reads list-wide row preferences once at the ChatList level so 250–1,500 rows don't each subscribe to Zustand. */
export function useChatRowConfig(): ChatRowConfig {
  const bp = useUi((s) => s.bigPicture);
  const smooth = useSettings((s) => (bp ? s.bigPictureChatSmooth : s.smoothMessages));
  const myId = useSession((s) => s.user?.id ?? null);
  const personalOn = useSettings((s) => s.sevenTvPersonalEmotes);
  const sevenTvCosmetics = useSettings((s) => s.sevenTvCosmetics);
  const shortcutsOn = useModShortcuts();
  const quickMinutes = useQuickTimeoutMinutes();
  const actionsPlace = useModActionsPlace();
  const clock = useClock();
  return useMemo(
    () => ({ bp, smooth, myId, personalOn, shortcutsOn, quickMinutes, actionsPlace, clock, sevenTvCosmetics }),
    [bp, smooth, myId, personalOn, shortcutsOn, quickMinutes, actionsPlace, clock, sevenTvCosmetics],
  );
}

interface ChatMessageRowProps {
  platform?: SideKickBadgePlatform;
  /** The side this chatter bet on in the running prediction (Kick's biggest bets and the viewer's own): a 1 or 2 before the badges. */
  pick?: PredictionPick;
  /** Timeout, ban and delete on hover, for moderators; absent otherwise. */
  moderation?: RowModeration;
  /** A viewer who wants them: a deleted message shows its text, struck through. */
  showDeleted?: boolean;
  message: ChatMessage;
  showTimestamp: boolean;
  /** 7TV emotes rendered from plain words. */
  words: ReadonlyMap<string, Emote>;
  highlights: RowHighlights;
  /** Without it the name is plain text. */
  onUserClick?(username: string, anchor: HTMLElement): void;
  /** Shows a Reply button on hover. */
  onReply?(message: ChatMessage): void;
  /** Opens the conversation this message is part of. */
  onOpenThread?(messageId: string): void;
  /** Replies to this message (directly or to its replies) that chat holds. */
  replyCount?: number;
  /** In a conversation view, the first message's id: replies to it skip the quote. */
  quoteHiddenFor?: string;
  /** Role, sub, 7TV and friend badges before the name; off in the conversation view. */
  badges?: boolean;
}

/** The room the icons above a message need, with the fade at the top of the chat. */
const TOP_EDGE_PX = 48;

/** At the top of the chat the icons would be cut off, so there they go under the message. */
function markTopEdge(event: { currentTarget: HTMLElement }) {
  const row = event.currentTarget;
  const list = row.closest('[role="log"]');
  row.toggleAttribute("data-top-edge", !!list && row.getBoundingClientRect().top - list.getBoundingClientRect().top < TOP_EDGE_PX);
}

export const ChatMessageRow = memo(function ChatMessageRow(props: ChatMessageRowProps) {
  const config = useContext(ChatRowConfigContext);
  if (config) return <ChatMessageRowInner {...props} config={config} />;
  return <ChatMessageRowStandalone {...props} />;
});

function ChatMessageRowStandalone(props: ChatMessageRowProps) {
  const config = useChatRowConfig();
  return <ChatMessageRowInner {...props} config={config} />;
}

const ChatMessageRowInner = memo(function ChatMessageRowInner({
  platform = "kick",
  message,
  showTimestamp,
  words,
  highlights,
  onUserClick,
  onReply,
  onOpenThread,
  replyCount = 0,
  quoteHiddenFor,
  badges = true,
  moderation,
  showDeleted = false,
  pick,
  config,
}: ChatMessageRowProps & { config: ChatRowConfig }) {
  const { sender, replyTo, deleted, parts } = message;
  const { bp, smooth, myId, personalOn, shortcutsOn, quickMinutes, actionsPlace, clock, sevenTvCosmetics } = config;
  const decor = useChatterDecorWithFlags(sender.id, sevenTvCosmetics);
  // Our own message is already on screen from the outbox when its echo mounts here, so it must not animate in again.
  const ownMessage = myId !== null && myId === sender.id;
  const personal = personalOn ? decor.sevenTv?.personal : undefined;
  const content = useMemo(() => {
    if (!personal?.length) return renderMessage(parts, words);
    // A chatter's personal 7TV emotes apply to their own messages only.
    const merged = new Map(words);
    for (const emote of personal) merged.set(emote.name, emote);
    return renderMessage(parts, merged);
  }, [parts, words, personal]);
  const images = useMemo(() => messageImages(parts), [parts]);
  const clips = useMemo(() => messageClips(parts), [parts]);

  const { mentionName, friends } = highlights;
  const own = mentionName !== null && sender.username.toLowerCase() === mentionName.toLowerCase();
  const mentioned = useMemo(
    () => mentionName !== null && !own && addressesUser({ parts, replyTo }, mentionName),
    [parts, replyTo, mentionName, own],
  );
  const highlighted = useMemo(() => !own && containsHighlight(parts, highlights.words), [parts, highlights.words, own]);
  const friend = friends.includes(sender.username.toLowerCase());
  const info = friend ? highlights.friendInfo[sender.username.toLowerCase()] : undefined;
  const style = highlights.friendStyle;
  const friendBadge = friend && (style === "badge" || style === "both");
  const friendRow = friend && (style === "highlight" || style === "both");
  const friendStars = friend && style === "stars";
  const paint = decor.sevenTv?.paint;

  const modAllowed = moderation !== undefined && !message.pending && !message.reward && moderation.allows(sender);
  /** A moderator or broadcaster may delete what they wrote themselves too. */
  const ownDeletable = moderation !== undefined && !message.pending && !message.reward && !deleted && moderation.own(sender);
  const pinAllowed = moderation !== undefined && !message.pending && !message.reward && !deleted && moderation.canPin(message);
  const modActions = modAllowed || pinAllowed || ownDeletable;
  const actionsAbove = modActions && actionsPlace === "above";
  /** Kick's mod shortcuts on the name: Ctrl+Shift bans, Shift deletes, Ctrl times out. */
  const shortcutFor = (event: { ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }): "ban" | "delete" | "timeout" | null => {
    if (!modAllowed || event.metaKey || !shortcutsOn) return null;
    if (event.ctrlKey && event.shiftKey) return "ban";
    if (event.shiftKey) return deleted ? null : "delete";
    return event.ctrlKey ? "timeout" : null;
  };
  /**
   * Shift+click on a message replies to it, Ctrl+click copies it as "name: text": on the row itself, not on a name, a link, an emote or a
   * button, which do their own things.
   */
  const shiftReply = onReply !== undefined && !deleted && !message.pending;
  const onRowItself = (event: MouseEvent<HTMLDivElement>) => !(event.target as Element).closest("button, a, [data-emote]");
  const shiftPressesRow = (event: MouseEvent<HTMLDivElement>) => event.shiftKey && !event.ctrlKey && !event.altKey && onRowItself(event);
  const ctrlPressesRow = (event: MouseEvent<HTMLDivElement>) =>
    event.ctrlKey && !event.shiftKey && !event.altKey && !message.pending && onRowItself(event);
  // A small "Copied" shows over the pointer for a moment when the text has been copied.
  const [copied, setCopied] = useState<{ x: number; y: number } | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  const copyMessage = (at: { x: number; y: number }) => {
    const text = partsToText(parts).trim();
    if (!text) return;
    navigator.clipboard.writeText(`${sender.username}: ${text}`).then(
      () => {
        setCopied(at);
        clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(null), COPIED_MS);
      },
      () => undefined,
    );
  };
  /** Big Picture: R replies to the message the keyboard is on, C copies it, M mutes its author. */
  const onRowKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !bigPictureActive()) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "r" && shiftReply) {
      event.preventDefault();
      onReply(message);
    } else if (key === "c" && !message.pending) {
      event.preventDefault();
      const box = event.currentTarget.getBoundingClientRect();
      copyMessage({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
    } else if (key === "m" && !message.pending) {
      event.preventDefault();
      muteChatter({ id: sender.id, username: sender.username });
    }
  };
  const openCard = (event: MouseEvent<HTMLButtonElement>) => {
    const shortcut = shortcutFor(event);
    if (moderation && shortcut) {
      event.preventDefault();
      if (shortcut === "ban") moderation.ban(message);
      else if (shortcut === "delete") moderation.remove(message);
      else moderation.timeout(message, quickMinutes);
      return;
    }
    onUserClick?.(sender.username, event.currentTarget);
  };

  return (
    <div
      className={cn(
        "group/row relative border-l-2 px-4 py-1 break-words transition-[background-color,opacity] duration-150 hover:bg-white/[0.03]",
        smooth && !ownMessage && "motion-safe:animate-[msg-in_140ms_var(--ease-out-quick)]",
        actionsAbove && "focus-within:z-10 hover:z-10",
        message.pending && !message.accepted && "opacity-60 [--msg-opacity:0.6]",
        mentioned
          ? "border-signal bg-signal-soft/60 hover:bg-signal-soft"
          : highlighted
            ? "border-amber bg-amber/10 hover:bg-amber/15"
            : friendRow
              ? "border-[#f5c518] bg-[#f5c518]/[0.07] hover:bg-[#f5c518]/10"
              : "border-transparent",
      )}
      data-selectable
      data-bp-row
      tabIndex={-1}
      onKeyDown={onRowKey}
      onMouseEnter={actionsAbove ? markTopEdge : undefined}
      onFocus={actionsAbove ? markTopEdge : undefined}
      data-shift-reply={shiftReply ? "" : undefined}
      data-ctrl-copy={message.pending ? undefined : ""}
      onMouseDown={shiftReply ? (event) => shiftPressesRow(event) && event.preventDefault() : undefined}
      onClick={(event) => {
        if (shiftReply && shiftPressesRow(event)) onReply(message);
        else if (ctrlPressesRow(event)) copyMessage({ x: event.clientX, y: event.clientY });
      }}
    >
      {replyTo &&
        replyTo.id !== quoteHiddenFor &&
        (onOpenThread && replyTo.id ? (
          <button
            type="button"
            onClick={() => onOpenThread(message.id)}
            title={t("Show the conversation")}
            className="mb-0.5 flex w-full min-w-0 cursor-pointer items-center gap-1 text-left text-2xs text-fog hover:text-mist"
          >
            <CornerUpLeft className="size-3 shrink-0" />
            <span className="truncate">
              <span className="font-medium text-mist">@{replyTo.username}</span> {replyTo.text}
            </span>
          </button>
        ) : (
          <div className="mb-0.5 truncate border-l-2 border-seam-strong pl-2 text-2xs text-fog">
            <span className="font-medium text-mist">@{replyTo.username}</span> {replyTo.text}
          </div>
        ))}
      {showTimestamp && (
        <time data-clock className="mr-1.5 font-mono text-2xs tabular text-fog" dateTime={new Date(message.createdAt).toISOString()}>
          {clock(message.createdAt)}
        </time>
      )}
      <span data-who>
        {badges && (
          <>
            {pick && (
              <span
                title={t("Bet {v1} on {v2}", { v1: formatViewers(pick.amount), v2: pick.title })}
                // overflow-hidden puts the baseline at the bottom edge, as the badge images have it, so both sit on the same line.
                className="mr-1 inline-block size-4 overflow-hidden rounded-[4px] text-center align-[-3px] text-[0.625rem] leading-4 font-bold text-black"
                style={{ background: OUTCOME_COLORS[pick.index] }}
              >
                {pick.index + 1}
              </span>
            )}
            <RoleBadges roles={sender.roles} />
            <SideKickBadges platform={platform} userId={sender.id} username={sender.username} />
            {sender.badges.map((badge) => (
              <img
                key={badge.imageUrl}
                src={badge.imageUrl}
                alt={badge.name}
                title={badge.name}
                width={16}
                height={16}
                draggable={false}
                data-badge
                className="mr-1 inline-block size-4 align-[-3px]"
              />
            ))}
            {decor.sevenTv?.badge && (
              <img
                src={decor.sevenTv.badge.url}
                alt={decor.sevenTv.badge.tooltip}
                title={decor.sevenTv.badge.tooltip}
                height={16}
                draggable={false}
                data-badge="wide"
                className="mr-1 inline-block h-4 w-auto align-[-3px]"
              />
            )}
            {friendBadge && (
              <span
                data-badge
                title={info?.note ? t("Friend · {note}", { note: info.note }) : t("Friend")}
                className="mr-1 inline-block size-4 rounded-sm bg-[#f5c518] p-[3px] align-[-3px]"
              >
                {/* inline-block with a block child: its baseline is the bottom edge, like the image badges. */}
                <Star className="block size-2.5 fill-black text-black" aria-label={t("Friend")} />
              </span>
            )}
            {friendStars && (
              <span className="mr-0.5 text-[#f5c518]" aria-label={t("Friend")}>
                ★
              </span>
            )}
          </>
        )}
        <NameTag
          user={sender.username}
          title={info?.note || undefined}
          onClick={onUserClick ? openCard : undefined}
          // Shift+click would start a text selection.
          onMouseDown={(event) => shortcutFor(event) && event.preventDefault()}
          style={
            paint
              ? {
                  backgroundImage: paint.backgroundImage,
                  backgroundSize: paint.backgroundSize,
                  backgroundPosition: "center",
                  backgroundClip: "text",
                  WebkitBackgroundClip: "text",
                  color: "transparent",
                  filter: paint.filter,
                }
              : sender.color
                ? { color: sender.color }
                : undefined
          }
        >
          {info?.nickname || sender.username}
        </NameTag>
        {friendStars && <span className="ml-0.5 text-[#f5c518]">★</span>}
        {info?.nickname && <span className="ml-1 text-2xs text-fog">({sender.username})</span>}
      </span>
      <span data-sep className="text-fog">
        :{" "}
      </span>
      {deleted && !showDeleted ? (
        <span className="rounded bg-raised px-1.5 py-px text-2xs text-fog italic">{t("message deleted")}</span>
      ) : (
        <>
          {deleted && (
            <span className="mr-1.5 rounded bg-alert/15 px-1 py-px align-middle text-[0.625rem] font-semibold tracking-wide text-alert uppercase">
              {t("deleted")}
            </span>
          )}
          <span
            data-txt
            className={cn("text-paper whitespace-pre-line", deleted && "text-fog line-through decoration-alert/60 grayscale opacity-70")}
          >
            {content.map((part, index) =>
              part.type === "text" ? (
                <ChatText key={index} text={part.text} me={mentionName} onUserClick={onUserClick} />
              ) : (
                <EmoteStack key={index} emotes={part.emotes} />
              ),
            )}
          </span>
        </>
      )}
      {!deleted && images.length > 0 && <ChatImages urls={images} />}
      {!deleted && clips.length > 0 && <ChatClips ids={clips} />}
      {/* Big Picture, captions style: what the keys do on the message the keyboard is on (shown by the stylesheet only). */}
      {bp && (
        <div className="bp-acts" aria-hidden>
          {shiftReply && (
            <span>
              <kbd>R</kbd> {t("Reply")}
            </span>
          )}
          <span>
            <kbd>C</kbd> {t("Copy")}
          </span>
          <span>
            <kbd>M</kbd> {t("Mute")}
          </span>
        </div>
      )}
      {replyCount > 0 && onOpenThread && !replyTo && (
        <button
          type="button"
          onClick={() => onOpenThread(message.id)}
          className="mt-0.5 flex cursor-pointer items-center gap-1 text-2xs font-medium text-signal hover:underline"
        >
          <MessagesSquare className="size-3" />
          {tn(replyCount, "{count} reply", "{count} replies")}
        </button>
      )}
      {((onReply && !deleted) || modActions) && (
        <div
          className={cn(
            "absolute right-2 hidden items-center gap-0.5 rounded-md border border-seam bg-graphite p-0.5 shadow-[var(--shadow-pop)] group-focus-within/row:flex group-hover/row:flex",
            // Overlaps the row's padding, so the pointer reaches it without leaving the row.
            actionsAbove
              ? "bottom-[calc(100%-4px)] group-data-[top-edge]/row:top-[calc(100%-4px)] group-data-[top-edge]/row:bottom-auto"
              : "top-1/2 -translate-y-1/2",
          )}
        >
          {modActions && moderation && (
            <MessageModActions
              message={message}
              moderation={moderation}
              punish={modAllowed}
              pin={pinAllowed}
              removable={modAllowed || ownDeletable}
              quickMinutes={quickMinutes}
            />
          )}
          {onReply && !deleted && (
            <button
              type="button"
              onClick={() => onReply(message)}
              aria-label={t("Reply to {username}", { username: sender.username })}
              title={t("Reply\nShift+click")}
              className="flex size-6 items-center justify-center rounded-md text-fog transition-colors hover:bg-hover hover:text-paper"
            >
              <CornerUpLeft className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {copied && <CopiedBubble x={copied.x} y={copied.y} />}
    </div>
  );
});

/** How long the "Copied" bubble stays; its fade in index.css is timed to it. */
const COPIED_MS = 1100;

/** "Copied" over the pointer, in the look of the app's tooltips. */
function CopiedBubble({ x, y }: { x: number; y: number }) {
  return createPortal(
    <div
      role="status"
      style={{ left: x, top: y - 12 }}
      className="copied-bubble pointer-events-none fixed z-[100] flex items-center gap-1 rounded-lg bg-paper px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[0_4px_16px_rgb(0_0_0/0.4)]"
    >
      <Check className="size-3.5" strokeWidth={2.5} />
      {t("Copied")}
      <span aria-hidden className="absolute -bottom-1 left-1/2 size-[9px] -translate-x-1/2 rotate-45 rounded-[1.5px] bg-paper" />
    </div>,
    document.fullscreenElement ?? document.body,
  );
}

function NameTag({
  user,
  onClick,
  onMouseDown,
  style,
  title,
  children,
}: {
  /** Whose name it is: a middle click on it opens their channel in a new panel (see ChatList). */
  user: string;
  onClick?(event: MouseEvent<HTMLButtonElement>): void;
  onMouseDown?(event: MouseEvent<HTMLButtonElement>): void;
  style?: CSSProperties;
  title?: string;
  children: ReactNode;
}) {
  if (!onClick)
    return (
      <span data-chat-user={user} className="[font-weight:var(--sc-name-weight,600)]" style={style} title={title}>
        {children}
      </span>
    );
  return (
    <button
      type="button"
      data-chat-user={user}
      onClick={onClick}
      onMouseDown={onMouseDown}
      title={title}
      className="cursor-pointer [font-weight:var(--sc-name-weight,600)] hover:underline"
      style={style}
    >
      {children}
    </button>
  );
}
