import { useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Gift, Rocket, Star } from "lucide-react";
import { renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { ChatText } from "../ChatLinks";
import { useClock } from "../clockFormat";
import type { EventModel } from "./eventModel";
import { useCelebrate, useCountUp, useFresh } from "./eventEffects";

/** The small pieces the event styles share. */

export function EventIcon({ icon, className }: { icon: EventModel["icon"]; className?: string }) {
  if (icon === "star") return <Star className={className} fill="currentColor" />;
  return icon === "gift" ? <Gift className={className} /> : <Rocket className={className} />;
}

export const Who = ({ children, className = "text-paper" }: { children: ReactNode; className?: string }) => (
  <span className={`font-semibold ${className}`}>{children}</span>
);

export function Time({ at }: { at: number }) {
  const clock = useClock();
  return (
    <span data-clock className="font-mono text-2xs text-fog tabular">
      {clock(at)}
    </span>
  );
}

/** The viewer's own words under an event, with their emotes. */
export function Message({ message, words, className }: { message: ChatMessage; words: ReadonlyMap<string, Emote>; className?: string }) {
  const content = useMemo(() => renderMessage(message.parts, words), [message.parts, words]);
  if (content.length === 0) return null;
  return (
    <p className={className ?? "mt-1 text-[1em] leading-snug break-words text-paper"}>
      {content.map((part, i) =>
        part.type === "text" ? <ChatText key={i} text={part.text} /> : <EmoteStack key={i} emotes={part.emotes} />,
      )}
    </p>
  );
}

/** The line that says what happened. How the event word itself looks is the style's: `emStyle`/`emClass`, and `whoClass`. */
export function Line({
  model,
  emStyle,
  emClass,
  whoClass,
}: {
  model: EventModel;
  emStyle?: CSSProperties;
  emClass?: string;
  whoClass?: string;
}) {
  return (
    <>
      <Who className={whoClass}>{model.who}</Who>
      {model.pre && <> {model.pre}</>}{" "}
      <span className={emClass ?? "font-semibold"} style={emStyle}>
        {model.em}
      </span>
      {model.post && <> {model.post}</>}
      {model.target && (
        <>
          {" "}
          <Who className={whoClass}>{model.target}</Who>
        </>
      )}
    </>
  );
}

/** One line of "who gifted a sub to whom" under a gift. */
export const recipientKey = (name: string, i: number) => `${name}:${i}`;

/** What an event does when it is fresh: counts up its number and throws confetti from `anchor`. */
export function useEventFx(
  model: EventModel,
  createdAt: number,
): { fresh: boolean; value: number; anchor: RefObject<HTMLDivElement | null> } {
  const fresh = useFresh(createdAt);
  const value = useCountUp(model.big?.value ?? 0, fresh);
  const anchor = useRef<HTMLDivElement>(null);
  useCelebrate(anchor, fresh && model.headline, {
    power: model.power,
    colors: [model.accent, model.accent, "#eef1ef", "#b4bab6"],
    shapes: model.shapes,
    angle: model.angle,
  });
  return { fresh, value, anchor };
}

/** The raid's Hog Rider charging in from the left. */
export const RAID_CHARGE = "raid-charge 600ms cubic-bezier(0.23, 1, 0.32, 1) 120ms both";
export const ENTER_ANIMATION = "event-in 280ms cubic-bezier(0.23, 1, 0.32, 1) both";
