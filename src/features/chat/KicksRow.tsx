import { memo, useMemo } from "react";
import { useClock } from "./clockFormat";
import { renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useSettings } from "@/features/settings/settings";
import { ChatText } from "./ChatLinks";
import { EventRow } from "./events/EventRow";
import { t } from "@/i18n";

const FALLBACK_COLOR = "#53fc18";

/** The minimal style of a Kicks gift in chat: who sent which gift for how much, with the gift's picture and their message. Square, like the sub cards. */
const MinimalKicksRow = memo(function MinimalKicksRow({
  message,
  showTimestamp,
  words,
}: {
  message: ChatMessage;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
}) {
  const kicks = message.kicks;
  const content = useMemo(() => renderMessage(message.parts, words), [message.parts, words]);
  const clock = useClock();
  if (!kicks || message.deleted) return null;
  const color = kicks.color ?? FALLBACK_COLOR;
  return (
    <div className="py-0.5">
      <div
        className="flex items-center gap-2.5 overflow-hidden border-l-[3px] bg-raised/70 px-2.5 py-1.5"
        style={{ borderLeftColor: color, backgroundImage: `linear-gradient(90deg, ${color}22, transparent 70%)` }}
      >
        {kicks.imageUrl && (
          <img
            src={kicks.imageUrl}
            alt=""
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
            className="size-9 shrink-0 object-contain"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-2xs text-mist">
            {showTimestamp && (
              <span data-clock className="font-mono text-fog tabular">
                {clock(message.createdAt)}
              </span>
            )}
            <span className="min-w-0 break-words">
              <span className="font-semibold text-paper">{message.sender.username}</span> {t("gifted")}{" "}
              <span className="font-semibold" style={{ color }}>
                {kicks.name}
              </span>{" "}
              <span className="text-fog tabular-nums">
                · {kicks.amount.toLocaleString()} {t("KICKs")}
              </span>
            </span>
          </p>
          {content.length > 0 && (
            <p className="mt-0.5 text-[1em] leading-snug break-words text-paper">
              {content.map((part, i) =>
                part.type === "text" ? <ChatText key={i} text={part.text} /> : <EmoteStack key={i} emotes={part.emotes} />,
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
});

/** A Kicks gift in chat, in the style the viewer picked: a plain row, or a card that celebrates. */
export const KicksRow = memo(function KicksRow(props: { message: ChatMessage; showTimestamp: boolean; words: ReadonlyMap<string, Emote> }) {
  const minimal = useSettings((s) => s.eventStyle) === "minimal";
  return minimal ? <MinimalKicksRow {...props} /> : <EventRow {...props} />;
});
