import { formatAgo } from "@/lib/format";
import { getLanguage } from "@/i18n";

/** A partner's weekly schedule is saved in their own time zone; viewers see it in theirs. Weekdays count from Monday, 0. */
export interface ScheduleRow {
  day: number;
  /** `HH:MM` in the partner's zone. An end before the start is after midnight. */
  start: string;
  end?: string;
  title?: string;
}

export interface Slot {
  start: number;
  end: number | null;
  title: string;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

const formats = new Map<string, Intl.DateTimeFormat>();
function formatIn(tz: string): Intl.DateTimeFormat {
  let format = formats.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(tz, format);
  }
  return format;
}

/** What clocks in `tz` show at the time `at`, written as if it were UTC. */
function wallTime(at: number, tz: string): number {
  const part = Object.fromEntries(
    formatIn(tz)
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  return Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute, part.second);
}

/** The time at which clocks in `tz` show `wall`. The offset is taken twice: the second one is valid at the result itself. */
function fromWallTime(wall: number, tz: string): number {
  const offset = (at: number) => wallTime(at, tz) - Math.floor(at / 1000) * 1000;
  return wall - offset(wall - offset(wall));
}

const dayNumber = (at: number, tz: string) => Math.floor(wallTime(at, tz) / DAY);

/** Weekday in the viewer's zone, Monday 0. */
export function weekdayIn(at: number, tz: string): number {
  // 1 January 1970 was a Thursday.
  return (dayNumber(at, tz) + 3) % 7;
}

/** The time of day in the viewer's zone, to sort by. */
export const clockIn = (at: number, tz: string) => wallTime(at, tz) % DAY;

/** Whole days between now and `at` in the viewer's zone: 0 today, 1 tomorrow. */
export function daysAway(at: number, now: number, tz: string): number {
  return dayNumber(at, tz) - dayNumber(now, tz);
}

/** "in 5 hours", "tomorrow", "in 3 days": by the viewer's calendar, so that tomorrow evening is never two days away. */
export function startsIn(at: number, now: number, tz: string): string {
  const days = daysAway(at, now, tz);
  return days === 0 ? formatAgo(at, now) : new Intl.RelativeTimeFormat(getLanguage(), { numeric: "auto" }).format(days, "day");
}

function minutes(time: string | undefined): number | null {
  const match = /^(\d\d):(\d\d)$/.exec(time ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** The coming occurrence of every row, soonest first; one that is still running counts as coming unless `running` is false. */
export function comingSlots(rows: readonly ScheduleRow[], tz: string, now: number, running = true): Slot[] {
  const today = dayNumber(now, tz);
  const weekday = weekdayIn(now, tz);
  const slots: Slot[] = [];
  for (const row of rows) {
    const from = minutes(row.start);
    if (from === null) continue;
    const to = minutes(row.end);
    const until = to === null ? null : to > from ? to : to + 24 * 60;
    const nextDay = today + ((row.day - weekday + 7) % 7);
    // Last week's too: a stream over midnight that began yesterday may still be running.
    for (const day of [nextDay - 7, nextDay, nextDay + 7]) {
      const start = fromWallTime(day * DAY + from * MINUTE, tz);
      let end = until === null ? null : fromWallTime(day * DAY + until * MINUTE, tz);
      // A start in the hour the clock change skips moves past an end right after it.
      if (end !== null && end <= start) end = start + (until! - from) * MINUTE;
      if (((running && end) || start) <= now) continue;
      slots.push({ start, end, title: row.title ?? "" });
      break;
    }
  }
  return slots.sort((a, b) => a.start - b.start);
}

/** When `day` begins in `tz`, or `days` later; NaN, which is neither before nor after anything, for a day that does not exist. */
function midnight(day: string, tz: string, days = 0): number {
  const wall = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(wall) ? NaN : fromWallTime(wall + days * DAY, tz);
}

/** Whether the partner has a break: until the day they are back begins in their zone. */
export function isPaused(pause: string | undefined, tz: string, now: number): boolean {
  return pause !== undefined && now < midnight(pause, tz);
}

/** Whether the whole of `day` is over in `tz`: a discount code's last day. */
export function dayOver(day: string, tz: string, now: number): boolean {
  return now >= midnight(day, tz, 1);
}
