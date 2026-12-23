import { z } from "zod";
import { create } from "zustand";
import { readPersisted, writePersisted } from "@/lib/persist";

const EntrySchema = z.object({
  kind: z.enum(["channel", "category"]),
  /** A channel's key or a category's slug; both say when they are Twitch's (`twitch:…`). */
  id: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
});
const Schema = z.object({ entries: z.array(EntrySchema) });
const STORAGE_KEY = "search-history";
const MAX_ENTRIES = 8;

export type SearchEntry = z.infer<typeof EntrySchema>;

/** What the user opened from the search, the latest first. Kept on this device. */
export const useSearchHistory = create<{ entries: readonly SearchEntry[] }>(() => ({ entries: [] }));

const same = (a: SearchEntry, b: SearchEntry) => a.kind === b.kind && a.id === b.id;

function save(entries: readonly SearchEntry[]): void {
  useSearchHistory.setState({ entries });
  void writePersisted(STORAGE_KEY, { entries });
}

export async function loadSearchHistory(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, Schema).catch(() => undefined);
  if (stored) useSearchHistory.setState({ entries: stored.entries });
}

export function rememberSearch(entry: SearchEntry): void {
  save([entry, ...useSearchHistory.getState().entries.filter((e) => !same(e, entry))].slice(0, MAX_ENTRIES));
}

export function forgetSearch(entry: SearchEntry): void {
  save(useSearchHistory.getState().entries.filter((e) => !same(e, entry)));
}

export function clearSearchHistory(): void {
  save([]);
}

/** How well a channel's name answers what was typed: the very name first, then names that begin with it, then the rest; live before offline. */
export function searchRank(names: readonly string[], term: string, live: boolean): number {
  const typed = term.trim().toLowerCase();
  const lower = names.map((n) => n.toLowerCase());
  const match = lower.includes(typed) ? 4 : lower.some((n) => n.startsWith(typed)) ? 2 : 0;
  return match + (live ? 1 : 0);
}
