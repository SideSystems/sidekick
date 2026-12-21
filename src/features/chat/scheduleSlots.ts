import { t } from "@/i18n";

/** Clock-aligned slots for scheduled messages (every full hour, every :00 and :30, …). */
export const INTERVALS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440] as const;

/** A slot can still be sent this long after it started. */
export const GRACE_MS = 3 * 60_000;

interface Slots {
  /** Minutes between sends. */
  every: number;
  /** Minute the slots start at. */
  offset: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function intervalLabel(every: number): string {
  if (every < 60) return t("Every {every} min", { every: every });
  if (every === 60) return t("Every hour");
  if (every === 1440) return t("Every day");
  return t("Every {v1} hours", { v1: every / 60 });
}

/** Offsets are minutes within the first hour of the interval (or the whole interval if shorter). */
export function maxOffset(every: number): number {
  return Math.min(every, 60) - 1;
}

/** "at :00, :30" / "at :15" / "from :05". */
export function slotLabel(every: number, offset: number): string {
  if (every >= 60) return `at :${pad(offset)}`;
  const minutes: string[] = [];
  for (let m = offset; m < 60; m += every) minutes.push(`:${pad(m)}`);
  return minutes.length > 4 ? `from :${pad(offset)}` : `at ${minutes.join(", ")}`;
}

/** Start of the most recent slot at or before `now`, in local time. */
export function lastSlot(slots: Slots, now: number): number {
  const d = new Date(now);
  d.setSeconds(0, 0);
  const minuteOfDay = d.getHours() * 60 + d.getMinutes();
  const since = (((minuteOfDay - slots.offset) % slots.every) + slots.every) % slots.every;
  return d.getTime() - since * 60_000;
}

export function nextSlot(slots: Slots, now: number): number {
  return lastSlot(slots, now) + slots.every * 60_000;
}

/** The slot to send now, or null: one that started after the last edit, within the grace time, not sent yet. */
export function dueSlot(slots: Slots & { updatedAt: number }, lastSent: number, now: number): number | null {
  const slot = lastSlot(slots, now);
  return slot > slots.updatedAt && now - slot < GRACE_MS && slot > lastSent ? slot : null;
}
