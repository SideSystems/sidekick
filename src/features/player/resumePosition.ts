const KEY = "vod-resume";
const MAX_ENTRIES = 200;
const MIN_SECONDS = 10;
const END_MARGIN_SECONDS = 30;

type Entries = Record<string, number>;

function read(): Entries {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Entries) : {};
  } catch {
    return {};
  }
}

/** Where the viewer stopped in a recording, or 0 to start from the beginning. */
export function savedPosition(id: string): number {
  const value = read()[id];
  return typeof value === "number" && Number.isFinite(value) && value >= MIN_SECONDS ? value : 0;
}

/** Remembers the position; near the start or the end it forgets the recording instead (it counts as not started or finished). */
export function savePosition(id: string, seconds: number, duration: number): void {
  const entries = read();
  const keep = Number.isFinite(seconds) && seconds >= MIN_SECONDS && !(duration > 0 && seconds > duration - END_MARGIN_SECONDS);
  delete entries[id];
  if (keep) entries[id] = Math.floor(seconds);
  // Insertion order is oldest first; the re-added entry above moves to the end.
  const keys = Object.keys(entries);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete entries[old];
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Storage full or blocked: resuming is a convenience, not worth an error.
  }
}
