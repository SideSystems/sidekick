import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import type { Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import type { EventModel } from "./eventModel";
import { ENTER_ANIMATION, EventIcon, RAID_CHARGE, Line, Message, recipientKey, Time, useEventFx, Who } from "./eventParts";
import { t } from "@/i18n";

const INK = "#07150a";
const mix = (color: string, percent: number, into: string) => `color-mix(in srgb, ${color} ${percent}%, ${into})`;

/** Volume scale: the louder the event, the louder the box. Quiet is a tint, notable adds a watermark number, big is a raised solid block. */
const BOX: Record<EventModel["level"], (c: string) => CSSProperties> = {
  0: (c) => ({ background: mix(c, 10, "#0f1211"), padding: "6px 10px" }),
  1: (c) => ({
    background: `linear-gradient(100deg, ${mix(c, 22, "#121614")}, ${mix(c, 6, "#121614")})`,
    boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.09), 0 3px 8px rgb(0 0 0 / 0.5)",
    padding: "8px 12px",
  }),
  2: (c) => ({
    background: `linear-gradient(180deg, ${mix(c, 78, "#fff")}, ${c})`,
    color: INK,
    boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.5), inset 0 -2px 0 rgb(0 0 0 / 0.16), 0 3px 0 ${mix(c, 52, "#000")}, 0 9px 16px rgb(0 0 0 / 0.5)`,
    padding: "11px 14px",
    marginBottom: 6,
  }),
};

/** A big block's number moved under its line, on one row with its unit. A mascot takes room, so it moves sooner. */
const NUMBER_UNDER_SM = "@max-sm:flex @max-sm:basis-full @max-sm:items-baseline @max-sm:gap-1.5 @max-sm:text-left";
const NUMBER_UNDER_2XS = "@max-2xs:flex @max-2xs:basis-full @max-2xs:items-baseline @max-2xs:gap-1.5 @max-2xs:text-left";

export function VolumeEvent({
  model,
  message,
  showTimestamp,
  words,
}: {
  model: EventModel;
  message: ChatMessage;
  showTimestamp: boolean;
  words: ReadonlyMap<string, Emote>;
}) {
  const { fresh, value, anchor } = useEventFx(model, message.createdAt);
  const { level, accent, big } = model;
  const solid = level === 2;
  const time = showTimestamp && <Time at={message.createdAt} />;

  const recipients = model.recipients.length > 0 && (
    <div className="mx-2 pl-3.5">
      {model.recipients.map((name, i) => (
        <div key={recipientKey(name, i)} className="relative flex items-baseline gap-1.5 py-[3px] pr-2 pl-5 text-xs text-fog">
          <span
            aria-hidden
            className="absolute top-0 left-0.5 h-1/2 w-3 rounded-bl-[7px] border-b-[1.5px] border-l-[1.5px] border-white/15"
          />
          {!model.headline && i === 0 && time}
          <span>
            <Who className="text-mist">{model.who}</Who> {t("gifted a sub to")} <Who className="text-mist">{name}</Who>
          </span>
        </div>
      ))}
    </div>
  );
  if (!model.headline) return <div className="py-0.5">{recipients}</div>;

  return (
    <>
      <div
        className={cn("@container px-2 py-[3px]", model.mascot && !model.mascot.framed && "pt-9 @max-xs:pt-6")}
        style={fresh ? { animation: ENTER_ANIMATION } : undefined}
      >
        <div
          className={cn(
            "relative rounded-[9px] text-[0.8125rem] leading-snug text-mist",
            (!model.mascot || model.mascot.framed) && "overflow-hidden",
            // In a narrow chat a clip gives the text its room and stays behind it, faded; the Hog Rider shrinks.
            model.mascot && (model.mascot.framed ? "@max-xs:pl-3.5!" : "@max-xs:pl-20!"),
          )}
          style={{
            ...BOX[level](accent),
            ...(model.mascot ? { paddingLeft: model.mascot.framed ? (model.mascot.wide ? 140 : 92) : 112 } : null),
          }}
        >
          {model.mascot?.framed && (
            <img
              aria-hidden
              alt=""
              src={model.mascot.src}
              draggable={false}
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 h-full object-cover select-none @max-xs:w-full @max-xs:opacity-35",
                model.mascot.wide ? "w-36" : "w-[5.5rem]",
              )}
              style={{ maskImage: "linear-gradient(to right, #000 55%, transparent)" }}
            />
          )}
          {model.mascot && !model.mascot.framed && (
            <img
              aria-hidden
              alt=""
              src={model.mascot.src}
              draggable={false}
              className="pointer-events-none absolute -bottom-1 left-2 h-[5.75rem] select-none @max-xs:h-[4.25rem]"
              style={{ filter: "drop-shadow(0 4px 3px rgb(0 0 0 / 0.35))", ...(fresh ? { animation: RAID_CHARGE } : null) }}
            />
          )}
          {model.image && (
            <img
              aria-hidden
              alt=""
              src={model.image}
              draggable={false}
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute top-1/2 -right-3 h-[170%] -translate-y-1/2 object-contain select-none"
              style={{ opacity: solid ? 0.3 : 0.3, maskImage: "linear-gradient(to left, #000 35%, transparent)" }}
            />
          )}
          {level === 1 && big && !model.image && (
            <span
              aria-hidden
              className="pointer-events-none absolute -right-1 -bottom-4 text-[66px] leading-none font-extrabold tracking-[-0.05em] select-none"
              style={{ color: accent, opacity: 0.17 }}
            >
              {big.value.toLocaleString()}
            </span>
          )}
          <div className="relative flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {!model.mascot && (
              <div ref={solid ? undefined : anchor} className="flex shrink-0" style={{ color: solid ? INK : accent }}>
                <EventIcon icon={model.icon} className="size-3.5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-1.5">
                {time}
                <span>
                  <Line
                    model={model}
                    whoClass={solid ? "" : "text-paper"}
                    emClass={solid ? "rounded px-1.5 font-bold" : "font-semibold"}
                    emStyle={solid ? { background: "rgb(7 21 10 / 0.14)", color: INK } : { color: accent }}
                  />
                </span>
              </p>
              {model.note && (
                <p className="text-[0.6875rem]" style={{ color: solid ? "rgb(7 21 10 / 0.62)" : undefined }}>
                  {model.note}
                </p>
              )}
            </div>
            {!solid && model.image && big && (
              <span
                className="relative ml-auto shrink-0 font-bold tabular-nums @max-2xs:ml-0 @max-2xs:basis-full"
                style={{ color: accent }}
              >
                {value.toLocaleString()} <span className="text-[0.625rem] tracking-[0.1em] uppercase opacity-80">{big.unit}</span>
              </span>
            )}
            {solid && big && (
              // Under the line when the chat is too narrow for both side by side: beside it, the line would be a word per row.
              <div ref={anchor} className={cn("shrink-0 text-right", model.mascot ? NUMBER_UNDER_SM : NUMBER_UNDER_2XS)}>
                <p className="text-[1.875rem] leading-[0.95] font-extrabold tracking-[-0.04em] tabular-nums">{value.toLocaleString()}</p>
                <p className="mt-0.5 text-[0.5625rem] leading-none font-bold tracking-[0.14em] uppercase opacity-70">{big.unit}</p>
              </div>
            )}
          </div>
          <Message
            message={message}
            words={words}
            className={cn("relative mt-1 text-[1em] leading-snug break-words", solid ? "text-[#07150a]" : "text-paper")}
          />
        </div>
      </div>
      {recipients}
    </>
  );
}
