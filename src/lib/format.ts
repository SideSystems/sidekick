import { getLanguage, t } from "@/i18n";
/** Formatters follow the app's language, so they are made when first needed in it. */
const formatters = new Map<string, Intl.NumberFormat | Intl.RelativeTimeFormat>();
function formatterFor<T extends Intl.NumberFormat | Intl.RelativeTimeFormat>(kind: string, make: (language: string) => T): T {
  const key = `${kind}:${getLanguage()}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = make(getLanguage());
    formatters.set(key, formatter);
  }
  return formatter as T;
}

export function formatViewers(count: number): string {
  return count < 1000
    ? String(count)
    : formatterFor("compact", (language) => new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 })).format(
        count,
      );
}

/** `1:04:09` style uptime; `null` for unparseable timestamps. */
export function formatUptime(startedAt: string, now: number): string | null {
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) return null;
  const total = Math.max(0, Math.floor((now - start) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export function formatClock(timestamp: number): string {
  return clock.format(timestamp);
}

/** `1:04:09` / `4:09` for a length in seconds. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** `4:09`, and `75:00` past an hour: what is left of a poll or a prediction, in whole seconds. */
export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const RELATIVE_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "3 days ago", "last week". */
export function formatAgo(timestamp: number, now: number): string {
  const diff = timestamp - now;
  for (const [unit, ms] of RELATIVE_STEPS) {
    if (Math.abs(diff) >= ms)
      return formatterFor("relative", (language) => new Intl.RelativeTimeFormat(language, { numeric: "auto" })).format(
        Math.round(diff / ms),
        unit,
      );
  }
  return t("just now");
}

const momentTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const momentDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "numeric", year: "numeric" });

/** The time of day to the second and its date, at the viewer's place. */
export const formatMoment = (timestamp: number) => ({ time: momentTime.format(timestamp), date: momentDate.format(timestamp) });
