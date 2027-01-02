import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { tokenizeText } from "@/kick/emotes";
import { useBoxTime } from "@/features/supporters/boxTime";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { Button } from "@/components/Button";
import { TwitchChatClient, type ChatState } from "@/platforms/twitch/chatClient";
import { loadTwitchChatExtras, wordsForMessage, type TwitchChatExtras } from "@/platforms/twitch/emotes";
import type { TwitchChatMessage } from "@/platforms/twitch/irc";
import { startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { SideKickBadges } from "@/features/badges/SideKickChatBadges";
import { useSettings } from "@/features/settings/settings";
import { PALETTES, resolveNamePaint } from "@/features/supporters/looks";
import { ChatHeart } from "@/features/supporters/SupporterHeart";
import { useSupporter } from "@/features/supporters/supporters";
import { t } from "@/i18n";

const MAX_LENGTH = 500;
/** Closer to the bottom than this, new messages keep the list scrolled down. */
const STICK_PX = 48;

const NO_EXTRAS: TwitchChatExtras = { words: new Map(), badges: new Map() };

/** One Twitch channel's chat, its client kept for as long as the hook is mounted. Reconnects when the user signs in or out. */
export function useTwitchChat(login: string) {
  const signedIn = useTwitchSession((s) => (s.phase === "signed-in" ? s.login : null));
  const [messages, setMessages] = useState<readonly TwitchChatMessage[]>([]);
  const [state, setState] = useState<ChatState>("connecting");
  const [client, setClient] = useState<TwitchChatClient | null>(null);

  useEffect(() => {
    const created = new TwitchChatClient(login, { onMessages: setMessages, onState: setState });
    created.connect();
    setClient(created);
    return () => created.close();
  }, [login, signedIn]);

  return { messages, state, client, me: signedIn };
}

export function useTwitchChatExtras(login: string, userId: number | null): TwitchChatExtras {
  const query = useQuery({
    queryKey: ["twitch-chat-extras", login, userId],
    queryFn: () => loadTwitchChatExtras(login, userId ?? 0),
    enabled: userId !== null,
    staleTime: 10 * 60_000,
  });
  return query.data ?? NO_EXTRAS;
}

export function TwitchMessageRow({ message, extras, me }: { message: TwitchChatMessage; extras: TwitchChatExtras; me: string | null }) {
  const parts = useMemo(() => tokenizeText(message.text, wordsForMessage(extras.words, message.emotes)), [message, extras]);
  const supporterLooks = useSettings((s) => s.supporterLooks);
  const known = useSupporter("twitch", null, message.login);
  const supporter = supporterLooks ? known : null;
  if (message.system) return <div className="px-4 py-1 text-2xs text-fog italic">{message.text}</div>;
  const mentioned = me !== null && message.login !== me && new RegExp(`(^|\\W)@?${me}(\\W|$)`, "i").test(message.text);
  const accent = supporter?.accent && !supporter.past && !mentioned ? PALETTES[supporter.look.palette].a : undefined;
  // This list shows no 7TV paints, so there is nothing to prefer.
  const paint = resolveNamePaint({ supporter, sevenTv: null, preferSevenTv: false });
  const time = new Date(message.sentAt);
  return (
    <div
      className={cn(
        "border-l-2 px-4 py-1 break-words hover:bg-white/[0.03]",
        mentioned ? "border-signal bg-signal-soft/60 hover:bg-signal-soft" : "border-transparent",
      )}
      style={accent ? { borderLeftColor: accent } : undefined}
    >
      <time className="mr-1.5 font-mono text-2xs tabular text-fog" dateTime={time.toISOString()}>
        {time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </time>
      {message.badges.map((key) => {
        const badge = extras.badges.get(key);
        return badge ? (
          <img key={key} src={badge.url} alt={badge.title} title={badge.title} className="mr-1 inline-block size-4 align-[-3px]" />
        ) : null;
      })}
      <SideKickBadges platform="twitch" username={message.login} />
      {supporter && <ChatHeart supporter={supporter} />}
      <span data-chat-name className="font-semibold" style={paint ?? (message.color ? { color: message.color } : undefined)}>
        {message.displayName}
      </span>
      <span className="text-mist">{message.action ? " " : ": "}</span>
      <span
        className={cn("text-paper", message.action && "italic")}
        style={message.action && message.color ? { color: message.color } : undefined}
      >
        {parts.map((part, index) =>
          part.type === "text" ? <Fragment key={index}>{part.text}</Fragment> : <EmoteStack key={index} emotes={part.emotes} />,
        )}
      </span>
    </div>
  );
}

export function TwitchChatPanel({ login, userId, plain = false }: { login: string; userId: number | null; plain?: boolean }) {
  useBoxTime(true, "chat");
  const { messages, state, client, me } = useTwitchChat(login);
  const extras = useTwitchChatExtras(login, userId);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && stick.current) list.scrollTop = list.scrollHeight;
  }, [messages]);

  return (
    <section aria-label={t("Chat")} className={cn("flex h-full min-h-0 flex-col", !plain && "bg-graphite")}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold tracking-[-0.01em] text-paper">{t("Chat")}</h2>
        <span className={cn("inline-flex items-center gap-1.5 text-2xs", state === "connected" ? "text-fog" : "text-amber")}>
          <span className="size-1.5 rounded-full bg-current" />
          {state === "connected" ? t("Live") : state === "connecting" ? t("Connecting") : t("Reconnecting")}
        </span>
      </header>
      <div
        ref={listRef}
        data-lenis-prevent
        className="min-h-0 flex-1 overflow-y-auto py-1 text-[0.8125rem] leading-relaxed"
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        }}
      >
        {messages.map((m) => (
          <TwitchMessageRow key={m.id} message={m} extras={extras} me={me} />
        ))}
      </div>
      <TwitchChatInput client={client} signedIn={me !== null} />
    </section>
  );
}

export function TwitchChatInput({ client, signedIn }: { client: TwitchChatClient | null; signedIn: boolean }) {
  const [text, setText] = useState("");
  const pending = useTwitchSession((s) => s.phase === "pending");
  if (!signedIn) {
    return (
      <div className="p-3 pt-2">
        <Button variant="primary" className="w-full" disabled={pending} onClick={() => void startTwitchSignIn()}>
          {pending ? t("Confirm the code on Twitch…") : t("Sign in to Twitch to chat")}
        </Button>
      </div>
    );
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (!text.trim() || !client) return;
    // The text stays when nothing went out (the chat is reconnecting, or reads anonymously after a refused login).
    void client.send(text).then((sent) => sent && setText(""));
  };
  return (
    <div className="p-3 pt-2">
      <textarea
        value={text}
        maxLength={MAX_LENGTH}
        rows={1}
        placeholder={t("Send a message")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-full resize-none rounded-md border border-seam bg-raised px-3 py-2 text-[0.8125rem] text-paper outline-none placeholder:text-fog focus:border-seam-strong"
      />
    </div>
  );
}
