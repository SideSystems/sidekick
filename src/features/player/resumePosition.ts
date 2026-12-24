const KEY = "vod-resume";
const MAX_ENTRIES = 200;
const MIN_SECONDS = 10;
/** This close to the end a recording counts as watched. */
export const END_MARGIN_SECONDS = 30;

type Entries = Record<string, number>;

function read(): Entries {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Entries) : {};
  } catch {
    return {};
  }
}

/** Where to start a recording: the spot the viewer stopped at in it, `leftLive` if they never opened it, or 0 for the beginning. */
export function resumePosition(id: string, leftLive = 0): number {
  const value = read()[id];
  if (value === undefined) return leftLive;
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_SECONDS ? value : 0;
}

/** Remembers the position; near the start or the end it is kept as 0 (not started or finished), so it starts over. */
export function savePosition(id: string, seconds: number, duration: number): void {
  const entries = read();
  const keep = Number.isFinite(seconds) && seconds >= MIN_SECONDS && !(duration > 0 && seconds > duration - END_MARGIN_SECONDS);
  delete entries[id];
  entries[id] = keep ? Math.floor(seconds) : 0;
  // Insertion order is oldest first; the re-added entry above moves to the end.
  const keys = Object.keys(entries);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete entries[old];
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Storage full or blocked: resuming is a convenience, not worth an error.
  }
}

const LIVE_KEY = "live-left";
const MAX_MOMENTS = 300;
/** A moment this close to the channel's last one continues the same visit and takes its place. */
const SAME_VISIT_MS = 5 * 60_000;

/** Oldest visit first. */
type Moment = { slug: string; at: number };

function readMoments(): Moment[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LIVE_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as Moment[]).filter((m) => typeof m?.slug === "string" && Number.isFinite(m.at)) : [];
  } catch {
    return [];
  }
}

/** Remembers how far a live stream was watched; `at` is the wall clock (ms) of the frame on screen. */
export function saveLeftLive(slug: string, at: number): void {
  const key = slug.toLowerCase();
  const moments = readMoments();
  const last = moments.findLastIndex((m) => m.slug === key);
  if (last >= 0 && Math.abs(at - moments[last]!.at) < SAME_VISIT_MS) moments.splice(last, 1);
  moments.push({ slug: key, at });
  try {
    localStorage.setItem(LIVE_KEY, JSON.stringify(moments.slice(-MAX_MOMENTS)));
  } catch {
    // As above.
  }
}

/** Seconds into a recording where the viewer last left it while it was live; 0 if they didn't watch, or stayed to the end. */
export function leftLiveAt(slug: string, video: { startedAt: number | null; durationSeconds: number }): number {
  const { startedAt, durationSeconds } = video;
  if (startedAt === null) return 0;
  const key = slug.toLowerCase();
  const moment = readMoments().findLast((m) => m.slug === key && m.at >= startedAt && m.at <= startedAt + durationSeconds * 1000);
  const seconds = moment ? Math.floor((moment.at - startedAt) / 1000) : 0;
  return seconds >= MIN_SECONDS && seconds <= durationSeconds - END_MARGIN_SECONDS ? seconds : 0;
}
