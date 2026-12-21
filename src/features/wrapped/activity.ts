/**
 * What the viewer does in SideKick, counted per day and kept on this computer only, so the next SideKick Wrapped has more to
 * show than follows: time watched per channel, per category and per hour of the day, chat messages per channel, emotes sent, clips
 * opened, time in the multistream and the SidePicker pictures picked.
 * Nothing here leaves the computer.
 *
 * Counts gather in memory and are added to what is on disk every half minute. The main window and the popped-out chat both
 * count, so each adds its own counts to the saved ones instead of saving its whole state over the other's.
 */
import { z } from "zod";
import { readPersisted, writePersisted } from "@/lib/persist";

const Counts = z.record(z.string(), z.number());

const DaySchema = z.object({
  /** Channel key → seconds watched. */
  watch: Counts.default({}),
  /** Category name → seconds watched. */
  categories: Counts.default({}),
  /** Hour of the day (local, "0"–"23") → seconds watched. */
  hours: Counts.default({}),
  /** Channel key → chat messages sent. */
  messages: Counts.default({}),
  /** Emote key → uses. */
  emotes: Counts.default({}),
  /** Kick channel slug → clips of it opened. */
  clips: Counts.default({}),
  /** Streams in the multistream ("1"–"9") → seconds it was open with that many. */
  multistream: Counts.default({}),
  /** SidePicker picture or GIF link → times picked to send. */
  pictures: Counts.default({}),
});

export const ActivitySchema = z.object({ days: z.record(z.string(), DaySchema) });

export type Activity = z.infer<typeof ActivitySchema>;
type Day = z.infer<typeof DaySchema>;
type Field = keyof Day;

const STORAGE_KEY = "wrapped-activity";
const FLUSH_MS = 30_000;

/** The local calendar day, as `YYYY-MM-DD`. */
export function dayKey(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

const emptyDay = (): Day => ({ watch: {}, categories: {}, hours: {}, messages: {}, emotes: {}, clips: {}, multistream: {}, pictures: {} });

/** `saved` with `pending` added to it, count by count. */
export function mergeActivity(saved: Activity, pending: Activity): Activity {
  const days = { ...saved.days };
  for (const [key, add] of Object.entries(pending.days)) {
    const day: Day = { ...emptyDay(), ...days[key] };
    for (const field of Object.keys(add) as Field[]) {
      const counts = { ...day[field] };
      for (const [name, n] of Object.entries(add[field])) counts[name] = (counts[name] ?? 0) + n;
      day[field] = counts;
    }
    days[key] = day;
  }
  return { days };
}

let pending: Activity = { days: {} };
let timer: ReturnType<typeof setTimeout> | undefined;

function add(field: Field, name: string, n: number, at = new Date()): void {
  if (!name || n <= 0) return;
  const key = dayKey(at);
  const day = (pending.days[key] ??= emptyDay());
  day[field][name] = (day[field][name] ?? 0) + n;
  timer ??= setTimeout(() => void flushActivity(), FLUSH_MS);
}

/** Adds what was counted since the last time to what is on disk. */
export async function flushActivity(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (Object.keys(pending.days).length === 0) return;
  const counted = pending;
  pending = { days: {} };
  try {
    const saved = (await readPersisted(STORAGE_KEY, ActivitySchema).catch(() => undefined)) ?? { days: {} };
    await writePersisted(STORAGE_KEY, mergeActivity(saved, counted));
  } catch {
    // Not lost: back into the counts for the next try.
    pending = mergeActivity(counted, pending);
  }
}

/** Everything counted so far, the counts not yet saved included. */
export async function readActivity(): Promise<Activity> {
  const saved = (await readPersisted(STORAGE_KEY, ActivitySchema).catch(() => undefined)) ?? { days: {} };
  return mergeActivity(saved, pending);
}

export function countMessage(channelKey: string): void {
  add("messages", channelKey, 1);
}

export function countClip(channelSlug: string): void {
  add("clips", channelSlug, 1);
}

export function countPicture(link: string): void {
  add("pictures", link, 1);
}

export function countMultistream(streams: number, ms: number): void {
  add("multistream", String(streams), Math.round(ms / 1000));
}

export function countEmotes(emoteKeys: readonly string[]): void {
  for (const key of emoteKeys) add("emotes", key, 1);
}

/** Time a live stream played (`ms`), with its category; counted at the hour it is added. */
export function countWatch(channelKey: string, category: string | null, ms: number): void {
  const seconds = Math.round(ms / 1000);
  const now = new Date();
  add("watch", channelKey, seconds, now);
  add("hours", String(now.getHours()), seconds, now);
  if (category) add("categories", category, seconds, now);
}
