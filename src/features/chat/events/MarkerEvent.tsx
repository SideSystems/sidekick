import { cn } from "@/lib/cn";
import type { Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import type { EventModel } from "./eventModel";
import { ENTER_ANIMATION, EventIcon, RAID_CHARGE, Line, Message, recipientKey, Time, useEventFx, Who } from "./eventParts";
import { t } from "@/i18n";

/** Marker: no boxes. Bigger type, a highlighter swipe on the event itself, and a large number for the notable and big ones. */
export function MarkerEvent({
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
  const time = showTimestamp && <Time at={message.createdAt} />;

  const recipients = model.recipients.map((name, i) => (
    <div key={recipientKey(name, i)} className="mt-0.5 mr-3.5 ml-[34px] flex items-baseline gap-1.5 text-xs text-fog">
      <span aria-hidden className="text-white/25">
        └
      </span>
      {!model.headline && i === 0 && time}
      <span>
        <Who className="text-mist">{model.who}</Who> {t("gifted a sub to")} <Who className="text-mist">{name}</Who>
      </span>
    </div>
  ));
  if (!model.headline) return <div className="py-1">{recipients}</div>;

  const numeric = big && level > 0;
  return (
    <>
      <div
        className={cn("@container", model.image && "overflow-hidden", level === 2 ? "relative mx-3.5 my-3.5" : "relative mx-3.5 my-2")}
        style={fresh ? { animation: ENTER_ANIMATION } : undefined}
      >
        {model.image && (
          <img
            aria-hidden
            alt=""
            src={model.image}
            draggable={false}
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute top-1/2 right-0 h-[140%] -translate-y-1/2 object-contain opacity-[0.18] select-none"
            style={{ maskImage: "linear-gradient(to left, #000 35%, transparent)" }}
          />
        )}
        {level === 2 && (
          <div aria-hidden className="mb-2 h-0.5 rounded" style={{ background: `linear-gradient(90deg, ${accent}, transparent 80%)` }} />
        )}
        <div className="relative flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.8125rem] leading-snug text-mist">
          {model.mascot && (
            <img
              aria-hidden
              alt=""
              src={model.mascot.src}
              draggable={false}
              className={cn(
                "pointer-events-none shrink-0 select-none",
                model.mascot.framed
                  ? cn(
                      "h-[4.25rem] rounded-xl object-cover @max-xs:h-14",
                      model.mascot.wide ? "w-32 @max-xs:w-24" : "w-[4.25rem] @max-xs:w-14",
                    )
                  : "-my-3 -mr-1 h-[4.75rem] @max-xs:h-16",
              )}
              style={{
                filter: "drop-shadow(0 4px 3px rgb(0 0 0 / 0.4))",
                ...(fresh && !model.mascot.framed ? { animation: RAID_CHARGE } : null),
              }}
            />
          )}
          {numeric ? (
            <div ref={anchor} className="min-w-12 shrink-0 text-right" style={{ color: accent }}>
              <p
                className={`${level === 2 ? "text-[2.5rem] @max-2xs:text-[2rem]" : "text-[1.625rem]"} leading-none font-extrabold tracking-[-0.04em] tabular-nums`}
              >
                {value.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[0.5rem] leading-none font-bold tracking-[0.14em] text-fog uppercase">{big.unit}</p>
            </div>
          ) : (
            <div ref={anchor} className="flex shrink-0" style={{ color: accent }}>
              <EventIcon icon={model.icon} className="size-3.5" />
            </div>
          )}
          {/* With a mascot and a number beside it, a narrow chat leaves the line no room: it goes under them. */}
          <div className={cn("min-w-0 flex-1", level === 2 && "text-[0.9375rem]", model.mascot && "@max-xs:basis-full")}>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              {time}
              <span>
                <Line
                  model={model}
                  emClass="-mx-0.5 rounded-[2px] px-[3px] font-bold text-paper"
                  emStyle={{ backgroundImage: `linear-gradient(transparent 52%, color-mix(in srgb, ${accent} 42%, transparent) 52%)` }}
                />
              </span>
            </p>
            {model.note && <p className="text-[0.6875rem] text-fog">{model.note}</p>}
          </div>
        </div>
        <Message message={message} words={words} className="relative mt-0.5 text-[1em] leading-snug break-words text-paper" />
      </div>
      {recipients}
    </>
  );
}
