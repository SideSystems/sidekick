import { createContext, useContext, useMemo } from "react";
import { formatClock } from "@/lib/format";

/** How a message's time reads. Absent: the system's own format, hours and minutes. */
export interface ClockFormat {
  hour24: boolean;
  seconds: boolean;
}

export const ClockFormatContext = createContext<ClockFormat | null>(null);

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor({ hour24, seconds }: ClockFormat): Intl.DateTimeFormat {
  const key = `${hour24}${seconds}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: seconds ? "2-digit" : undefined,
      hour12: !hour24,
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** The function that turns a message's time into text, in the format the surrounding window asks for. */
export function useClock(): (timestamp: number) => string {
  const format = useContext(ClockFormatContext);
  return useMemo(() => {
    if (!format) return formatClock;
    const formatter = formatterFor(format);
    return (timestamp: number) => formatter.format(timestamp);
  }, [format]);
}
