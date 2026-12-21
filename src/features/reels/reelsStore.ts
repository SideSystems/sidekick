import { z } from "zod";
import { create } from "zustand";
import { readPersisted, writePersisted } from "@/lib/persist";
import { ulid } from "@/lib/ulid";
import type { Reel } from "./reelsFeed";

/**
 * Clips kept in Saved, newest first, each maybe in some of the viewer's folders; and the clips already watched, which the other feeds
 * leave out once refreshed.
 */
const ReelsStateSchema = z.object({
  saved: z
    .array(
      z.object({
        clip: z.object({ id: z.string(), title: z.string(), sourceUrl: z.string() }).passthrough(),
        channelKey: z.string(),
        name: z.string().optional(),
        avatarUrl: z.string().nullish(),
        folders: z.array(z.string()).max(100).optional(),
      }),
    )
    .max(1_000),
  folders: z
    .array(z.object({ id: z.string(), name: z.string().max(60) }))
    .max(100)
    .default([]),
  seen: z.array(z.string()).max(5_000),
});

// The schema checks what a clip needs to play; the rest of it is kept as it was saved.
export type SavedReel = Reel & { folders?: string[] };
export interface ReelFolder {
  id: string;
  name: string;
}
interface ReelsState {
  saved: SavedReel[];
  folders: ReelFolder[];
  seen: string[];
}

const STORAGE_KEY = "reels";
/** The oldest watched clips are forgotten beyond this, so the file stays small. */
const MAX_SEEN = 3_000;
const MAX_SAVED = 1_000;
const SAVE_DEBOUNCE_MS = 1_000;

export const useReelsState = create<ReelsState & { loaded: boolean }>(() => ({ saved: [], folders: [], seen: [], loaded: false }));

let loading: Promise<void> | null = null;

/** Reads the saved and watched clips once; the feeds wait for it, so they know what to leave out. */
export function loadReelsState(): Promise<void> {
  loading ??= readPersisted(STORAGE_KEY, ReelsStateSchema)
    .catch(() => undefined)
    .then((stored) => useReelsState.setState({ ...((stored as ReelsState | undefined) ?? {}), loaded: true }));
  return loading;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { saved, folders, seen } = useReelsState.getState();
    void writePersisted(STORAGE_KEY, { saved, folders, seen });
  }, SAVE_DEBOUNCE_MS);
}

/** Whether the clip was watched before (the feeds skip it after a refresh). */
export function wasSeen(id: string): boolean {
  return seenIds().has(id);
}

let seenCache: { list: readonly string[]; set: Set<string> } | null = null;
function seenIds(): Set<string> {
  const { seen } = useReelsState.getState();
  if (seenCache?.list !== seen) seenCache = { list: seen, set: new Set(seen) };
  return seenCache.set;
}

export function markSeen(id: string): void {
  if (wasSeen(id)) return;
  const { seen } = useReelsState.getState();
  useReelsState.setState({ seen: [...seen, id].slice(-MAX_SEEN) });
  save();
}

export function useIsSaved(id: string): boolean {
  return useReelsState((s) => s.saved.some((r) => r.clip.id === id));
}

const update = (state: Partial<ReelsState>) => {
  useReelsState.setState(state);
  save();
};

/** Saves the reel at the top of Saved (in no folder yet); one saved already stays where it is. */
export function saveReel(reel: Reel): void {
  const { saved } = useReelsState.getState();
  if (saved.some((r) => r.clip.id === reel.clip.id)) return;
  const { clip, channelKey, name, avatarUrl } = reel;
  update({ saved: [{ clip, channelKey, name, avatarUrl, folders: [] }, ...saved].slice(0, MAX_SAVED) });
}

/** Takes the clip out of Saved, and so out of every folder. */
export function unsaveReel(id: string): void {
  update({ saved: useReelsState.getState().saved.filter((r) => r.clip.id !== id) });
}

/** Puts the saved clip into the folder, or takes it out when it is there. */
export function toggleInFolder(id: string, folder: string): void {
  update({
    saved: useReelsState.getState().saved.map((r) => {
      if (r.clip.id !== id) return r;
      const folders = r.folders ?? [];
      return { ...r, folders: folders.includes(folder) ? folders.filter((f) => f !== folder) : [...folders, folder] };
    }),
  });
}

/** Puts the saved clip into the folder (dropped on it); one there already stays. */
export function addToFolder(id: string, folder: string): void {
  const reel = useReelsState.getState().saved.find((r) => r.clip.id === id);
  if (reel && !reel.folders?.includes(folder)) toggleInFolder(id, folder);
}

/** Moves the saved clip to where `to` is (dragged there in the grid); the order holds in every folder. */
export function moveSaved(id: string, to: string): void {
  const saved = [...useReelsState.getState().saved];
  const from = saved.findIndex((r) => r.clip.id === id);
  const at = saved.findIndex((r) => r.clip.id === to);
  if (from < 0 || at < 0 || from === at) return;
  saved.splice(at, 0, ...saved.splice(from, 1));
  update({ saved });
}

/** A new folder at the end of the list; its id. */
export function createFolder(name: string): string {
  const id = ulid();
  update({ folders: [...useReelsState.getState().folders, { id, name: name.trim().slice(0, 60) }] });
  return id;
}

/** Renames the folder; an empty name keeps the old one. */
export function renameFolder(id: string, name: string): void {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return;
  update({ folders: useReelsState.getState().folders.map((f) => (f.id === id ? { ...f, name: trimmed } : f)) });
}

/** Deletes the folder; its clips stay saved. */
export function deleteFolder(id: string): void {
  const { saved, folders } = useReelsState.getState();
  update({
    folders: folders.filter((f) => f.id !== id),
    saved: saved.map((r) => (r.folders?.includes(id) ? { ...r, folders: r.folders.filter((f) => f !== id) } : r)),
  });
}

/** The saved reels, newest first: all of them, or those in one folder. */
export function savedReels(folder: string | null = null): SavedReel[] {
  const { saved } = useReelsState.getState();
  return folder ? saved.filter((r) => r.folders?.includes(folder)) : saved;
}
