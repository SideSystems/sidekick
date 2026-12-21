import { memo, useMemo } from "react";
import { Gift } from "lucide-react";
import { useClock } from "./clockFormat";
import { renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useSettings } from "@/features/settings/settings";
import { ChatText } from "./ChatLinks";
import { EventRow } from "./events/EventRow";
import { t } from "@/i18n";

/** The minimal style of a channel-points redemption in chat: who redeemed what, in the reward's colour, and their input. */
const MinimalRewardRow = memo(function MinimalRewardRow({
  message,
  showTimestamp,
  words,
}: {
  message: ChatMessage;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
}) {
  const reward = message.reward;
  const content = useMemo(() => renderMessage(message.parts, words), [message.parts, words]);
  const clock = useClock();
  if (!reward) return null;
  const color = reward.color ?? "#53fc18";
  return (
    <div className="py-0.5">
      <div
        className="overflow-hidden border-l-[3px] bg-raised/70 px-2.5 py-1.5"
        style={{ borderLeftColor: color, backgroundImage: `linear-gradient(90deg, ${color}22, transparent 70%)` }}
      >
        <p className="flex items-center gap-1.5 text-2xs text-mist">
          {showTimestamp && (
            <span data-clock className="font-mono text-fog tabular">
              {clock(message.createdAt)}
            </span>
          )}
          <Gift className="size-3.5 shrink-0" style={{ color }} />
          <span className="min-w-0 truncate">
            <span className="font-semibold text-paper">{message.sender.username}</span> {t("redeemed")}{" "}
            <span className="font-semibold" style={{ color }}>
              {reward.title}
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
  );
});

/** A channel-points redemption in chat, in the style the viewer picked: a plain row, or a card. */
export const RewardRow = memo(function RewardRow(props: {
  message: ChatMessage;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
}) {
  const minimal = useSettings((s) => s.eventStyle) === "minimal";
  return minimal ? <MinimalRewardRow {...props} /> : <EventRow {...props} />;
});
