import { CalendarDays } from "lucide-react";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo, formatClock } from "@/lib/format";
import { getLanguage, t } from "@/i18n";
import { comingSlots, daysAway, isPaused, weekdayIn } from "../schedule";
import { homeZone, type BlockOf } from "../schema";
import { Nothing, Sheet, Title } from "./parts";

/** Mon, Tue… from Monday, 0. */
export function weekdayName(day: number): string {
  // 1 January 2024 was a Monday.
  const name = new Intl.DateTimeFormat(getLanguage(), { weekday: "short", timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + day));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** "28 February", for a day saved as `YYYY-MM-DD`. */
function dayName(day: string): string {
  return new Intl.DateTimeFormat(getLanguage(), { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(`${day}T00:00:00Z`));
}

export function ScheduleBlock({ block, live }: { block: BlockOf<"schedule">; live: boolean }) {
  // Nothing here changes within a minute.
  const now = Math.floor(useNow() / 60_000) * 60_000;
  const zone = homeZone();
  const slots = comingSlots(block.rows, block.tz, now);
  const paused = isPaused(block.pause, block.tz, now);
  const next = slots.find((slot) => slot.start > now);
  const back = block.pause && paused ? t("Back on {date}", { date: dayName(block.pause) }) : "";
  const liveText = block.liveText || t("Live now");
  const status = back || (live ? liveText : "");

  if (block.look === "next") {
    const days = next && daysAway(next.start, now, zone);
    const day = days === 0 ? t("Today") : days === 1 ? t("Tomorrow") : "";
    return (
      <Sheet className="flex-row items-center justify-start gap-4">
        <span className="flex size-21 shrink-0 flex-col items-center justify-center rounded-[20px] bg-signal font-semibold text-signal-ink tabular">
          {next && !paused ? (
            <>
              <b className="text-3xl leading-none font-extrabold tracking-[-0.04em]">{weekdayName(weekdayIn(next.start, zone))}</b>
              {formatClock(next.start)}
            </>
          ) : (
            <CalendarDays aria-hidden className="size-8" />
          )}
        </span>
        <div className="min-w-0">
          <h3 className="text-xs text-fog">
            {paused ? t("A break") : live ? `${liveText} · ${t("Next stream")}` : block.title || t("Next stream")}
          </h3>
          <p className="text-[1.375rem] leading-tight font-bold tracking-[-0.03em]">
            {back || (next ? next.title || t("Stream") : t("Nothing planned yet"))}
          </p>
          {next && !paused && (
            <p className="text-xs text-fog">{[day, formatAgo(next.start, now), t("your time")].filter(Boolean).join(" · ")}</p>
          )}
        </div>
      </Sheet>
    );
  }

  const title = (
    <Title
      block={block}
      fallback={t("Stream schedule")}
      aside={
        <span className="flex shrink-0 flex-wrap items-center justify-end gap-2 text-xs font-normal text-fog">
          {status && <span className="rounded-full bg-signal-soft px-2.5 py-0.5 font-semibold text-signal">{status}</span>}
          {t("your time")}
        </span>
      }
    />
  );

  if (block.look === "week")
    return (
      <Sheet top>
        {title}
        <ol className={cn("grid flex-1 grid-cols-7 gap-1.5", paused && "opacity-45")}>
          {Array.from({ length: 7 }, (_, day) => {
            const streams = slots.filter((slot) => weekdayIn(slot.start, zone) === day);
            const today = weekdayIn(now, zone) === day;
            return (
              <li
                key={day}
                className={cn(
                  "flex min-w-0 flex-col items-center rounded-[14px] px-1.5 py-2.5 text-center text-xs",
                  streams.length > 0 ? "bg-raised" : "ring-1 ring-seam ring-inset",
                )}
              >
                <b className={cn("mb-auto rounded-full px-2 py-0.5 font-semibold", today ? "bg-signal text-signal-ink" : "text-fog")}>
                  {weekdayName(day)}
                </b>
                {streams.map((slot) => (
                  <span key={slot.start} className="mt-1.5 max-w-full">
                    <span className="block text-base font-bold tracking-[-0.03em] tabular">{formatClock(slot.start)}</span>
                    <span className="block leading-tight text-mist">{slot.title}</span>
                  </span>
                ))}
                {streams.length === 0 && <span className="text-fog">{block.freeText || t("free")}</span>}
              </li>
            );
          })}
        </ol>
      </Sheet>
    );

  const clockOf = (at: number) => at - daysAway(at, 0, zone) * 86_400_000;
  const week = [...slots].sort((a, b) => weekdayIn(a.start, zone) - weekdayIn(b.start, zone) || clockOf(a.start) - clockOf(b.start));
  return (
    <Sheet top>
      {title}
      {week.length === 0 && <Nothing />}
      <ol className={cn("flex flex-1 flex-col gap-1.5", paused && "opacity-45")}>
        {week.map((slot, i) => {
          const isNext = slot === next && !paused;
          return (
            <li
              key={i}
              className={cn(
                "flex max-h-14 min-w-0 flex-[1_0_38px] items-center gap-3 rounded-[14px] py-1 pr-3.5 pl-1",
                isNext ? "bg-signal-soft" : "bg-raised",
              )}
            >
              <span
                className={cn(
                  "grid w-[38px] shrink-0 place-items-center self-stretch rounded-[10px] font-bold",
                  isNext ? "bg-signal text-signal-ink" : "bg-hover text-mist",
                )}
              >
                {weekdayName(weekdayIn(slot.start, zone))}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold">{slot.title || t("Stream")}</span>
              {isNext && <span className="shrink-0 text-xs font-semibold text-signal">{formatAgo(slot.start, now)}</span>}
              <span className="shrink-0 text-mist tabular">
                {formatClock(slot.start)}
                {slot.end !== null && `–${formatClock(slot.end)}`}
              </span>
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}
