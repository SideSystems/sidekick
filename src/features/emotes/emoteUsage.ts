import { z } from "zod";
import { create } from "zustand";
import { emoteKey, type Emote } from "@/kick/emotes";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { countEmotes } from "@/features/wrapped/activity";

/** Favourites (starred in the picker) and how often each emote was used. */
export const EmoteUsageSchema = z.object({
  favorites: z.array(z.string()).max(500),
  /** Emote key → [uses, last used (ms)]. */
  used: z.record(z.string(), z.tuple([z.number(), z.number()])),
  /** Emote key → its picture as sent, so a summary (SideKick Wrapped) can show emotes no catalog is loaded for. */
  pictures: z.record(z.string(), z.string()).default({}),
});

type Usage = z.infer<typeof EmoteUsageSchema>;

const STORAGE_KEY = "emote-usage";
/** Oldest entries are dropped beyond this, so the file stays small. */
const MAX_TRACKED = 300;
const SAVE_DEBOUNCE_MS = 1_000;

export const useEmoteUsage = create<Usage>(() => ({ favorites: [], used: {}, pictures: {} }));

export async function loadEmoteUsage(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, EmoteUsageSchema).catch(() => undefined);
  if (stored) useEmoteUsage.setState(stored);
  followPersisted(STORAGE_KEY, EmoteUsageSchema, (usage) => useEmoteUsage.setState(usage));
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void writePersisted(STORAGE_KEY, useEmoteUsage.getState()), SAVE_DEBOUNCE_MS);
}

export function toggleFavorite(emote: Emote): void {
  const key = emoteKey(emote);
  const { favorites } = useEmoteUsage.getState();
  useEmoteUsage.setState({ favorites: favorites.includes(key) ? favorites.filter((k) => k !== key) : [...favorites, key] });
  save();
}

export function recordUse(emotes: readonly Emote[], now = Date.now()): void {
  if (emotes.length === 0) return;
  countEmotes(emotes.map(emoteKey));
  const used = { ...useEmoteUsage.getState().used };
  const pictures = { ...useEmoteUsage.getState().pictures };
  for (const emote of emotes) {
    const key = emoteKey(emote);
    used[key] = [(used[key]?.[0] ?? 0) + 1, now];
    pictures[key] = emote.url;
  }
  const keys = Object.keys(used);
  if (keys.length > MAX_TRACKED) {
    keys.sort((a, b) => (used[a]?.[1] ?? 0) - (used[b]?.[1] ?? 0));
    for (const key of keys.slice(0, keys.length - MAX_TRACKED)) {
      delete used[key];
      delete pictures[key];
    }
  }
  useEmoteUsage.setState({ used, pictures });
  save();
}

/** Most used first, recent use breaking ties; only emotes available here. */
export function frequentlyUsed(usable: readonly Emote[], used: Usage["used"], limit: number): Emote[] {
  return usable
    .filter((e) => used[emoteKey(e)])
    .sort((a, b) => {
      const [ua, ta] = used[emoteKey(a)] ?? [0, 0];
      const [ub, tb] = used[emoteKey(b)] ?? [0, 0];
      return ub - ua || tb - ta;
    })
    .slice(0, limit);
}
