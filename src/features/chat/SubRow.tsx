import { memo, useMemo } from "react";
import { Gift, Star } from "lucide-react";
import { useClock } from "./clockFormat";
import { renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useSettings } from "@/features/settings/settings";
import { ChatText } from "./ChatLinks";
import { EventRow } from "./events/EventRow";
import { t, tn } from "@/i18n";

const COLOR = "#53fc18";
/** A big gift lists everyone it went to; past this many the rest is summed up. */
const MAX_RECIPIENTS = 30;

const plural = (n: number, one: string, many: string) => tn(n, `{count} ${one}`, `{count} ${many}`);

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="overflow-hidden border-l-[3px] bg-raised/70 px-2.5 py-1.5"
      style={{ borderLeftColor: COLOR, backgroundImage: `linear-gradient(90deg, ${COLOR}22, transparent 70%)` }}
    >
      {children}
    </div>
  );
}

/**
 * The minimal style of a subscription notice in chat, as on kick.com: a new sub, a resub / anniversary (with the subscriber's own
 * message), or gifted subs: a card with the count and the gifter's total, then a line for everyone who got one.
 */
const MinimalSubRow = memo(function MinimalSubRow({
  message,
  showTimestamp,
  words,
}: {
  message: ChatMessage;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
}) {
  const sub = message.sub;
  const content = useMemo(() => renderMessage(message.parts, words), [message.parts, words]);
  const clock = useClock();
  if (!sub) return null;
  const name = <span className="font-semibold text-paper">{message.sender.username}</span>;
  const time = showTimestamp && (
    <span data-clock className="font-mono text-fog tabular">
      {clock(message.createdAt)}
    </span>
  );

  if (sub.kind === "gift") {
    const anonymous = message.sender.username === "Anonymous";
    const shown = sub.recipients.slice(0, MAX_RECIPIENTS);
    const hidden = sub.recipients.length - shown.length;
    return (
      <div className="flex flex-col gap-px py-0.5">
        {sub.header && (
          <Card>
            <p className="flex items-start gap-1.5 text-2xs text-mist">
              {time}
              <Gift className="mt-px size-3.5 shrink-0" style={{ color: COLOR }} />
              <span className="min-w-0 break-words">
                {name} {t("gifted")} <span style={{ color: COLOR }}>{plural(sub.count, "subscription", "subscriptions")}</span>{" "}
                {t("to the community!")}
                {!anonymous && sub.total !== null && (
                  <>
                    {" "}
                    {t("They've gifted a total of")} {sub.total} {t("in the channel.")}
                  </>
                )}
              </span>
            </p>
          </Card>
        )}
        {shown.map((recipient, i) => (
          <Card key={`${recipient}:${i}`}>
            <p className="flex items-center gap-1.5 text-2xs text-mist">
              {!sub.header && i === 0 && time}
              <Gift className="size-3.5 shrink-0" style={{ color: COLOR }} />
              <span className="min-w-0 break-words">
                {name} {t("gifted a subscription to")} <span className="font-semibold text-paper">{recipient}</span>
              </span>
            </p>
          </Card>
        ))}
        {hidden > 0 && (
          <p className="px-3 text-2xs text-fog">
            {t("and")} {hidden} {t("more")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="py-0.5">
      <Card>
        <p className="flex items-center gap-1.5 text-2xs text-mist">
          {time}
          <Star className="size-3.5 shrink-0" style={{ color: COLOR }} />
          <span className="min-w-0 break-words">
            {name}{" "}
            <span style={{ color: COLOR }}>
              {sub.kind === "resub"
                ? t("celebrates {amount} subscribed", { amount: plural(sub.months, "month", "months") })
                : t("subscribed")}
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
      </Card>
    </div>
  );
});

/** A subscription notice in chat, in the style the viewer picked: plain lines, or cards that celebrate. */
export const SubRow = memo(function SubRow(props: { message: ChatMessage; showTimestamp: boolean; words: ReadonlyMap<string, Emote> }) {
  const minimal = useSettings((s) => s.eventStyle) === "minimal";
  return minimal ? <MinimalSubRow {...props} /> : <EventRow {...props} />;
});
