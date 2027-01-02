import { memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { renderMessage } from "@/kick/emotes";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { useQuery } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import type { ChatMessage } from "@/kick/types";
import { getModEvents } from "@/kick/unofficial/modTools";
import { CATEGORIES, categoryOf, ChatterName, describe, ICONS, LineWithName, modeIcon } from "@/features/moddash/ModActions";
import { requestUserCard } from "./userCardBus";
import { formatMinutes } from "./useModeration";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { KEY_BASE, KEY_NEUTRAL, KEY_ON } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import type { ChatBuffer } from "./chatBuffer";
import { modActionMessage } from "./chatBuffer";
import { useClock } from "./clockFormat";
import { t } from "@/i18n";
import timeoutGif from "@/assets/mod-actions/timeout.gif";
import banGif from "@/assets/mod-actions/ban.gif";
import welcomeBackGif from "@/assets/mod-actions/welcome_back.gif";

const RED = "#ff5c5c";
const AMBER = "#f5b942";
const GREEN = "#53fc18";
const BLUE = "#5cb8ff";

/** Punishments in red, their lifting in green, timeouts in amber, everything else (modes, pins, polls, title…) in blue. */
function colorOf(type: string): string {
  if (type === "BannedUserAdded" || type === "BannedWordAdded" || type === "MessageDeleted" || type === "UnbanRequestRejected") return RED;
  if (type === "UserTimeouted") return AMBER;
  if (type === "BannedUserDeleted" || type === "UserTimeoutLifted" || type === "UnbanRequestApproved") return GREEN;
  return BLUE;
}

/**
 * A moving picture behind a timeout or a ban card. `position` keeps the gesture in the strip the card shows: the timeout's "T"
 * hands sit a little below the middle of its portrait, the referee's face in the upper part of the shot.
 */
interface Backdrop {
  src: string;
  /** The figure's size and place against the card's height. */
  height: string;
  top: string;
  right: string;
  /** Tames a bright picture so it doesn't wash the card out. */
  filter?: string;
  /** How strongly the blurred fill behind the figure shows. */
  fill: number;
  /** Show the picture as it is, whole and in its own colours (a bright one with words along its edge), only fading toward the text. */
  natural?: boolean;
}

const BACKDROPS: Record<string, Backdrop | undefined> = {
  // Portrait: taller than the card, shifted up so the face and the hands of the "T" both fit in it.
  UserTimeouted: { src: timeoutGif, height: "200%", top: "-30%", right: "24px", fill: 0.5 },
  // Wide shot under a white sky: the referee (left of centre) a little larger than the card and darkened, the sky's glow kept low.
  // Wide, with "WELCOME BACK!" along its bottom: the whole frame, a touch larger than the card, so the words show.
  BannedUserDeleted: { src: welcomeBackGif, height: "100%", top: "0", right: "0", fill: 0, natural: true },
  UserTimeoutLifted: { src: welcomeBackGif, height: "100%", top: "0", right: "0", fill: 0, natural: true },
  BannedUserAdded: { src: banGif, height: "150%", top: "4%", right: "8px", filter: "brightness(0.7) contrast(1.15)", fill: 0.2 },
};

/** Kinds whose subject is a chatter. */
const USER_CATEGORIES = new Set(["bans", "timeouts", "deleted", "unbans"]);

function iconOf(type: string): ReactNode {
  const category = categoryOf(type);
  return category === "modes" ? modeIcon(type) : (ICONS[category ?? ""] ?? <Ban className="size-4" />);
}

/** Kick sends these to every viewer of the chat; the rest come from the moderators' log. */
export const PUBLIC_TYPES = new Set(["BannedUserAdded", "BannedUserDeleted", "UserTimeouted", "UserTimeoutLifted"]);

/** What a viewer who isn't a moderator is told: what happened and for how long, not who did it. */
function publicLine(action: { type: string; minutes: number | null }): string {
  if (action.type === "UserTimeouted")
    return action.minutes ? t("was timed out for {v1}", { v1: formatMinutes(action.minutes) }) : t("was timed out");
  if (action.type === "BannedUserAdded") return t("was banned");
  if (action.type === "BannedUserDeleted") return t("was unbanned");
  return t("had the timeout lifted");
}

/**
 * A mod action: a card in the action's colour, like the 7TV emote notices. Moderators see who did it; everyone else
 * (`anonymous`) only the bans and timeouts in `PUBLIC_TYPES`, without the moderator.
 */
export const ModActionRow = memo(function ModActionRow({
  message,
  showTimestamp,
  slug,
  anonymous = false,
}: {
  message: ChatMessage;
  showTimestamp: boolean;
  slug: string;
  anonymous?: boolean;
}) {
  const clock = useClock();
  const action = message.modAction;
  // The title is a chatter's name for these kinds; otherwise a heading ("Title changed") or a word, which has no colour.
  if (!action) return null;
  const titleIsUser = USER_CATEGORIES.has(categoryOf(action.type) ?? "") && action.subject !== null;
  const color = colorOf(action.type);
  const backdrop = BACKDROPS[action.type];
  const { title, line } = describe(action);
  return (
    <div className="px-2" style={{ paddingBlock: "var(--sc-gap, 4px)" }}>
      <div
        className={cn(
          "relative flex items-center gap-3 overflow-hidden rounded-r-lg border-l-[3px] bg-raised/70 px-3 py-2",
          // Room for the picture behind a timeout or a ban.
          backdrop && "min-h-[78px] py-3",
        )}
        style={{ borderLeftColor: color, backgroundImage: `linear-gradient(90deg, ${color}26, transparent 75%)` }}
      >
        {backdrop && (
          // The clip plays behind the right of the card: a blurred fill of it across the strip, the figure itself in front with
          // soft edges all round, both in the card's colour (luminosity over the tinted card), fading out toward the text.
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-[58%] [mask-image:linear-gradient(to_left,black_45%,transparent)] motion-reduce:hidden"
            // The mask isolates the layer, so it carries the colour the pictures take on.
            style={{ backgroundColor: backdrop.natural ? undefined : `${color}40` }}
          >
            {!backdrop.natural && (
              <img
                src={backdrop.src}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full scale-110 object-cover mix-blend-luminosity"
                style={{ opacity: backdrop.fill, filter: `blur(12px) ${backdrop.filter ?? ""}` }}
              />
            )}
            <img
              src={backdrop.src}
              alt=""
              loading="lazy"
              decoding="async"
              className={cn(
                "absolute w-auto max-w-none",
                backdrop.natural
                  ? "opacity-90"
                  : "opacity-80 mix-blend-luminosity [mask-image:radial-gradient(ellipse_50%_50%_at_50%_50%,black_55%,transparent_100%)]",
              )}
              style={{ height: backdrop.height, top: backdrop.top, right: backdrop.right, filter: backdrop.filter }}
            />
          </span>
        )}
        <span aria-hidden className="relative shrink-0 [&_svg]:size-5" style={{ color }}>
          {iconOf(action.type)}
        </span>
        <div className="relative min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[0.8em] font-semibold tracking-wide uppercase" style={{ color }}>
            {anonymous ? t("Chat") : t("Mod action")}
            {showTimestamp && (
              <span data-clock className="font-mono font-normal tracking-normal text-fog normal-case tabular">
                {clock(message.createdAt)}
              </span>
            )}
          </p>
          <p className="text-[1em] leading-snug break-words text-mist">
            {titleIsUser ? (
              <ChatterName name={title} slug={slug} onOpen={requestUserCard} />
            ) : (
              <span className="font-semibold text-paper">{t(title)}</span>
            )}{" "}
            {anonymous ? publicLine(action) : <LineWithName line={line} name={action.by} slug={slug} onOpen={requestUserCard} />}
          </p>
          {action.message && <QuotedMessage message={action.message} />}
        </div>
      </div>
    </div>
  );
});

/** The message an action was about (the pinned one), under the card's line: who wrote it and what, emotes included. */
function QuotedMessage({ message }: { message: ChatMessage }) {
  const { words } = useCatalog();
  const content = useMemo(() => renderMessage(message.parts, words), [message, words]);
  return (
    <p className="mt-1 border-l-2 border-seam-strong pl-2 text-[0.95em] leading-snug break-words text-paper/90">
      <span data-chat-name className="font-semibold" style={{ color: message.sender.color ?? undefined }}>
        {message.sender.username}
      </span>
      <span className="text-fog">: </span>
      {content.map((part, index) =>
        part.type === "emote" ? <EmoteStack key={index} emotes={part.emotes} /> : <span key={index}>{part.text}</span>,
      )}
    </p>
  );
}

/** These come live from the chatroom (see chatPayloads), so the log's copies would only repeat them. */
const LIVE_TYPES = new Set(["BannedUserAdded", "BannedUserDeleted", "UserTimeouted"]);
const LIVE_CATEGORIES = new Set(["bans", "timeouts"]);

/**
 * For moderators: puts what the moderators do (modes, pins, polls, title, banned words…) into the chat as it happens, from Kick's
 * mod log. It shares the mod dashboard's request. Only actions after the chat opened; the first answer is the baseline.
 */
export function useModActionFeed(slug: string, buffer: ChatBuffer, canModerate: boolean, hidden: readonly string[]): void {
  const chatroomId = useWebChannel(slug).data?.chatroomId ?? null;
  // Bans and timeouts need no log; poll it only when something else is wanted.
  const wanted = CATEGORIES.some((c) => !LIVE_CATEGORIES.has(c.id) && !hidden.includes(c.id));
  const events = useQuery({
    queryKey: ["mod-events", chatroomId],
    queryFn: () => getModEvents(chatroomId as number),
    enabled: canModerate && wanted && chatroomId !== null,
    refetchInterval: 10_000,
    staleTime: 5_000,
  });
  const seen = useRef<{ room: number | null; until: number } | null>(null);
  useEffect(() => {
    const list = events.data;
    if (!list || chatroomId === null) return;
    const newest = Math.max(0, ...list.map((e) => e.at));
    const since = seen.current?.room === chatroomId ? seen.current.until : null;
    if (since !== null) {
      // The log doesn't hold the pinned message, but the chat has it (pins arrive live): it belongs to the newest pin only.
      const newestPin = list.find((e) => e.type === "MessagePinned");
      const pinned = buffer.getSnapshot().pinned?.message;
      // The log is newest first; the chat wants the oldest first.
      for (const e of [...list].reverse()) {
        if (e.at <= since || LIVE_TYPES.has(e.type)) continue;
        const id = `mod:${e.type}:${e.at}:${e.subject ?? ""}`;
        const message = e === newestPin ? pinned : undefined;
        buffer.push({
          type: "message",
          message: modActionMessage({ id, type: e.type, by: e.by, subject: e.subject, minutes: e.minutes, extra: e.extra, message }, e.at),
        });
      }
    }
    seen.current = { room: chatroomId, until: Math.max(newest, since ?? (list.length === 0 ? Date.now() : 0)) };
  }, [events.data, chatroomId, buffer]);
}

/** Which kinds of mod action the chat shows: one switch per kind, as the mod dashboard groups them. */
export function ModActionPicker({ hidden, onChange }: { hidden: readonly string[]; onChange(hidden: string[]): void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {CATEGORIES.map((c) => {
        const on = !hidden.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? [...hidden, c.id] : hidden.filter((h) => h !== c.id))}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium",
              KEY_BASE,
              on ? KEY_ON : KEY_NEUTRAL,
            )}
          >
            <span className="[&_svg]:size-3.5">{ICONS[c.id] ?? (c.id === "modes" ? modeIcon("Slow") : null)}</span>
            {t(c.label)}
          </button>
        );
      })}
    </div>
  );
}
