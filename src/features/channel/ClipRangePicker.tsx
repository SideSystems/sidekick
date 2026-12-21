import { useState } from "react";
import { Calendar } from "lucide-react";
import { ChevronLeft } from "@/components/animate-ui/icons/chevron-left";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";
import { Popover } from "@/components/Popover";
import { cn } from "@/lib/cn";
import { getLanguage, t } from "@/i18n";

/** Local midnights in ms; `to` is the day after the last one. */
export interface DateRange {
  from: number;
  to: number;
}

const day = (year: number, month: number, date: number) => new Date(year, month, date).getTime();
const shiftDay = (ms: number, by: number) => {
  const d = new Date(ms);
  return day(d.getFullYear(), d.getMonth(), d.getDate() + by);
};

/** "leden 2026" for a whole month, "31. 1. 2026" for a day, "5. 1. – 20. 1. 2026" for a period. */
export function rangeLabel({ from, to }: DateRange): string {
  const language = getLanguage();
  const start = new Date(from);
  if (start.getDate() === 1 && to === day(start.getFullYear(), start.getMonth() + 1, 1))
    return new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(start);
  const last = shiftDay(to, -1);
  const format = new Intl.DateTimeFormat(language, { day: "numeric", month: "numeric", year: "numeric" });
  return last === from ? format.format(start) : format.formatRange(start, new Date(last));
}

const STEP =
  "flex size-7 items-center justify-center rounded-md text-mist transition-colors hover:bg-hover hover:text-paper disabled:opacity-30 disabled:hover:bg-transparent";

/**
 * A chip that opens a month calendar: one click picks a day, a second click
 * a period; the month name switches to a grid of months, and "Whole month"
 * picks the one on show. Days after today can't be picked.
 */
export function ClipRangePicker({
  value,
  now,
  onChange,
  chipClass,
}: {
  value: DateRange | null;
  now: number;
  onChange(range: DateRange | null): void;
  chipClass(on: boolean): string;
}) {
  const today = new Date(now);
  const todayMs = day(today.getFullYear(), today.getMonth(), today.getDate());
  const viewOf = (ms: number) => ({ year: new Date(ms).getFullYear(), month: new Date(ms).getMonth() });
  const [view, setView] = useState(() => viewOf(value?.from ?? now));
  const [mode, setMode] = useState<"days" | "months">("days");
  const [anchor, setAnchor] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const language = getLanguage();
  const isCurrentMonth = view.year === today.getFullYear() && view.month === today.getMonth();

  // While picking, the band runs from the first click to the day under the pointer.
  const band =
    anchor !== null
      ? { lo: Math.min(anchor, hover ?? anchor), hi: Math.max(anchor, hover ?? anchor) }
      : value
        ? { lo: value.from, hi: shiftDay(value.to, -1) }
        : null;

  const first = new Date(view.year, view.month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const length = new Date(view.year, view.month + 1, 0).getDate();
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(2024, 0, 1 + i)),
  );
  const moveMonth = (by: number) => setView(viewOf(day(view.year, view.month + by, 1)));

  return (
    <Popover
      fixed
      label={t("Clips from a date or period")}
      className="w-72 p-3"
      onOpenChange={(open) => {
        if (!open) return;
        setView(viewOf(value?.from ?? now));
        setMode("days");
        setAnchor(null);
      }}
      trigger={(open) => (
        <span className={cn(chipClass(!!value || open), "flex items-center gap-1.5")}>
          <Calendar className="size-3.5" />
          {value ? rangeLabel(value) : t("Any date")}
        </span>
      )}
    >
      {(close) => {
        const pick = (range: DateRange | null) => {
          onChange(range);
          setAnchor(null);
          close();
        };
        return (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label={mode === "days" ? t("Previous month") : t("Previous year")}
                onClick={() => (mode === "days" ? moveMonth(-1) : setView({ ...view, year: view.year - 1 }))}
                className={STEP}
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setMode(mode === "days" ? "months" : "days")}
                className="rounded-md px-2 py-1 text-sm font-semibold text-paper capitalize tabular-nums transition-colors hover:bg-hover"
              >
                {mode === "days" ? new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(first) : view.year}
              </button>
              <button
                type="button"
                aria-label={mode === "days" ? t("Next month") : t("Next year")}
                disabled={mode === "days" ? isCurrentMonth : view.year >= today.getFullYear()}
                onClick={() => (mode === "days" ? moveMonth(1) : setView({ ...view, year: view.year + 1 }))}
                className={STEP}
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            {mode === "months" ? (
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 12 }, (_, month) => {
                  const future = day(view.year, month, 1) > todayMs;
                  const shown = view.month === month;
                  return (
                    <button
                      key={month}
                      type="button"
                      disabled={future}
                      onClick={() => {
                        setView({ year: view.year, month });
                        setMode("days");
                      }}
                      className={cn(
                        "h-9 rounded-lg text-xs font-medium capitalize transition-colors duration-150 disabled:opacity-30",
                        shown ? "bg-signal-soft text-signal" : "text-mist enabled:hover:bg-hover enabled:hover:text-paper",
                      )}
                    >
                      {new Intl.DateTimeFormat(language, { month: "short" }).format(new Date(view.year, month, 1)).replace(".", "")}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-y-0.5" onPointerLeave={() => setHover(null)}>
                {weekdays.map((name) => (
                  <span key={name} className="pb-1 text-center text-2xs font-medium text-fog capitalize">
                    {name.replace(".", "")}
                  </span>
                ))}
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`lead-${i}`} />
                ))}
                {Array.from({ length }, (_, i) => {
                  const ms = day(view.year, view.month, i + 1);
                  const inBand = band !== null && ms >= band.lo && ms <= band.hi;
                  const edge = band !== null && (ms === band.lo || ms === band.hi);
                  return (
                    <span
                      key={ms}
                      className={cn(
                        "flex h-8 items-center justify-center",
                        inBand && "bg-signal-soft",
                        band && ms === band.lo && "rounded-l-lg",
                        band && ms === band.hi && "rounded-r-lg",
                      )}
                    >
                      <button
                        type="button"
                        disabled={ms > todayMs}
                        aria-pressed={inBand}
                        onPointerEnter={() => setHover(ms)}
                        onClick={() => {
                          if (anchor === null) return setAnchor(ms);
                          pick({ from: Math.min(anchor, ms), to: shiftDay(Math.max(anchor, ms), 1) });
                        }}
                        className={cn(
                          "size-8 rounded-lg text-xs font-medium tabular-nums transition-colors duration-100 disabled:opacity-25",
                          edge
                            ? "bg-signal text-ink"
                            : inBand
                              ? "text-signal"
                              : "text-mist enabled:hover:bg-hover enabled:hover:text-paper",
                          ms === todayMs && !edge && "ring-1 ring-signal-line",
                        )}
                      >
                        {i + 1}
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <p className="text-center text-2xs text-fog">
              {anchor === null ? t("Pick a day, or two for a period") : t("Pick the last day, or the same one again")}
            </p>
            <div className="flex justify-between border-t border-seam pt-2 text-xs">
              <button type="button" onClick={() => pick(null)} className="rounded-md px-2 py-1 text-mist hover:bg-hover hover:text-paper">
                {t("Reset")}
              </button>
              <button
                type="button"
                onClick={() => pick({ from: day(view.year, view.month, 1), to: day(view.year, view.month + 1, 1) })}
                className="rounded-md px-2 py-1 text-signal hover:bg-signal-soft"
              >
                {t("Whole month")}
              </button>
            </div>
          </div>
        );
      }}
    </Popover>
  );
}
