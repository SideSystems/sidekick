import { useEffect, useMemo, useRef, useState } from "react";
import { AtSign, CornerUpLeft } from "lucide-react";
import { X } from "@/components/animate-ui/icons/x";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";
import { addressesUser, renderMessage } from "@/kick/emotes";
import { partsToText } from "@/kick/unofficial/chatPayloads";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { t } from "@/i18n";
import type { ChatBuffer } from "./chatBuffer";
import { startReply } from "./composerBus";
import { ChatSongs, messageSongs } from "./SoundCloud";
import { ChatClips, ChatImages, ChatText, messageClips, messageImages } from "./ChatLinks";
import { useLiveChat } from "./liveChat";

/** Newest mentions kept; older ones drop off. */
const MAX_MENTIONS = 50;
/** Writing in chat within this many messages of a mention reads it (as does replying to it, however old). */
const READ_WITHIN_MESSAGES = 30;
/** The ids already looked at are forgotten past this many (a mention is still never listed twice). */
const MAX_CHECKED = 5_000;

/**
 * Messages that address `me` (an @mention or a reply to them), newest first: those in the chat when it opened (its history) and
 * every one that comes in. `unread` holds the ids of the live ones nobody has marked as read yet: opening the panel does not read them.
 */
function useMentions(buffer: ChatBuffer | null, me: string | null) {
  const [mentions, setMentions] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState<ReadonlySet<string>>(new Set());
  const unreadAtRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    setMentions([]);
    setUnread(new Set());
    unreadAtRef.current.clear();
    if (!buffer || !me) return;
    const startedAt = Date.now();
    const checked = new Set<string>();
    const found = new Set<string>();
    // Live unread mentions with the running number of the message they came in on; answering one (or writing within
    // READ_WITHIN_MESSAGES messages of it) is what reads it.
    let seq = 0;
    let lastReceived = -1;
    const unreadAt = unreadAtRef.current;
    const collect = () => {
      const snapshot = buffer.getSnapshot();
      // Trim oldest checked IDs FIFO instead of clearing all at once (which would re-scan history).
      while (checked.size > MAX_CHECKED) {
        const oldest = checked.values().next().value;
        if (oldest === undefined) break;
        checked.delete(oldest);
      }
      const freshCount = lastReceived < 0 ? snapshot.messages.length : snapshot.received - lastReceived;
      lastReceived = snapshot.received;
      // On initial load or history replacement (freshCount === 0 while unchecked), scan all; on live flushes scan only the fresh tail.
      const slice = freshCount > 0 && freshCount < snapshot.messages.length ? snapshot.messages.slice(-freshCount) : snapshot.messages;
      const fresh: ChatMessage[] = [];
      const answered = new Set<string>();
      for (const message of slice) {
        if (checked.has(message.id)) continue;
        checked.add(message.id);
        seq++;
        if (message.sender.username.toLowerCase() === me) {
          for (const [id, at] of unreadAt) {
            if (seq - at <= READ_WITHIN_MESSAGES || message.replyTo?.id === id) {
              answered.add(id);
              unreadAt.delete(id);
            }
          }
          continue;
        }
        if (found.has(message.id) || !addressesUser(message, me)) continue;
        if (found.size >= MAX_MENTIONS * 4) {
          const oldest = found.values().next().value;
          if (oldest !== undefined) found.delete(oldest);
        }
        found.add(message.id);
        fresh.push(message);
        if (message.createdAt > startedAt) {
          unreadAt.set(message.id, seq);
          if (unreadAt.size > MAX_MENTIONS) {
            const oldest = unreadAt.keys().next().value;
            if (oldest !== undefined) unreadAt.delete(oldest);
          }
        }
      }
      if (answered.size > 0) setUnread((ids) => new Set([...ids].filter((id) => !answered.has(id))));
      if (fresh.length === 0) return;
      let keptIds: Set<string> | null = null;
      setMentions((list) => {
        const next = [...list, ...fresh].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_MENTIONS);
        keptIds = new Set(next.map((m) => m.id));
        return next;
      });
      const live = fresh.filter((m) => unreadAt.has(m.id));
      if (live.length > 0) {
        setUnread((ids) => {
          const next = new Set(ids);
          for (const m of live) next.add(m.id);
          if (keptIds) {
            for (const id of next) if (!keptIds.has(id)) next.delete(id);
          }
          return next;
        });
      }
    };
    collect();
    return buffer.subscribe(collect);
  }, [buffer, me]);

  const markAllRead = () => {
    unreadAtRef.current.clear();
    setUnread(new Set());
  };
  // A mention that dropped off the list is no longer unread either.
  const unreadCount = mentions.reduce((n, m) => n + (unread.has(m.id) ? 1 : 0), 0);

  return { mentions, unread, unreadCount, markAllRead };
}

/**
 * Next to the channel points: who has addressed you in this chat, with the time, and a reply on each. The panel opens over the chat
 * from the bar it sits in (that bar is its positioned parent).
 */
export function MentionsButton({ me }: { me: string | null }) {
  const buffer = useLiveChat((s) => s.buffer);
  const words = useLiveChat((s) => s.catalog?.words);
  const [open, setOpen] = useState(false);
  const { mentions, unread, unreadCount, markAllRead } = useMentions(buffer, me);
  const rootRef = useRef<HTMLSpanElement>(null);
  // Opening the panel reads what is in it (the dot goes out), but those rows stay marked as new for as long as it is open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!open) {
      setFresh((ids) => (ids.size === 0 ? ids : new Set()));
      return;
    }
    if (unread.size === 0) return;
    setFresh((ids) => new Set([...ids, ...unread]));
    markAllRead();
  }, [open, unread]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const rows = useMemo(
    () =>
      words
        ? mentions.map((message) => ({
            message,
            content: renderMessage(message.parts, words),
            images: messageImages(message.parts),
            clips: messageClips(message.parts),
            songs: messageSongs(message.parts),
          }))
        : [],
    [mentions, words],
  );
  if (!me) return null;

  return (
    <span ref={rootRef} className="contents">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Mentions")}
        title={unreadCount > 0 ? t("{v1} unread mentions", { v1: unreadCount }) : t("Mentions of you")}
        className={cn(
          "relative flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors",
          open ? "bg-signal-soft text-signal" : "text-mist hover:bg-hover hover:text-paper",
        )}
      >
        <AtSign className="size-4 text-signal" />
        {unreadCount > 0 && (
          <span
            data-decor-anim
            className="absolute top-1 right-1 size-2 rounded-full bg-signal ring-2 ring-graphite motion-safe:animate-[signal-pulse_2s_ease-in-out_infinite]"
          />
        )}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 flex max-h-[min(440px,60vh)] w-full flex-col overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]">
          <div className="flex items-center gap-2 border-b border-seam px-3 py-2.5">
            <p className="flex-1 text-[0.8125rem] font-semibold text-paper">{t("Mentions of you")}</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("Close")}
              className="-mr-1 rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
            >
              <X animateOnHover animateOnTap className="size-4" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-fog">
                {t("No one has mentioned you yet. Mentions and replies to you show up here.")}
              </p>
            ) : (
              <ul className="divide-y divide-seam">
                {rows.map(({ message, content, images, clips, songs }) => (
                  <li
                    key={message.id}
                    className={cn(
                      "group/mention flex items-start gap-2 border-l-2 px-3 py-2 transition-colors hover:bg-hover",
                      fresh.has(message.id) ? "border-signal bg-signal-soft/40" : "border-transparent",
                    )}
                  >
                    <div className="min-w-0 flex-1 text-[0.8125rem] leading-snug break-words whitespace-pre-line text-paper">
                      <div className="mb-0.5 flex items-baseline gap-2">
                        <span className="font-semibold" style={message.sender.color ? { color: message.sender.color } : undefined}>
                          {message.sender.username}
                        </span>
                        <time className="font-mono text-2xs text-fog tabular">{formatClock(message.createdAt)}</time>
                      </div>
                      {content.map((part, i) =>
                        part.type === "text" ? <ChatText key={i} text={part.text} me={me} /> : <EmoteStack key={i} emotes={part.emotes} />,
                      )}
                      {images.length > 0 && <ChatImages urls={images} />}
                      {clips.length > 0 && <ChatClips ids={clips} />}
                      {songs.length > 0 && <ChatSongs urls={songs} />}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        startReply({
                          messageId: message.id,
                          username: message.sender.username,
                          text: partsToText(message.parts).slice(0, 200),
                        });
                        setOpen(false);
                      }}
                      aria-label={t("Reply to {v1}", { v1: message.sender.username })}
                      title={t("Reply")}
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-fog transition-colors hover:bg-signal-soft hover:text-signal focus-visible:bg-signal-soft focus-visible:text-signal"
                    >
                      <CornerUpLeft className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
