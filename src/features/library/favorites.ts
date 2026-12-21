import { z } from "zod";
import { create } from "zustand";
import { readPersisted, writePersisted } from "@/lib/persist";

/** The channels the user starred, in the order they dragged them into (lowercase slugs). Kept apart from the follows: they come from Kick. */
const Schema = z.object({ slugs: z.array(z.string()) });
const STORAGE_KEY = "favorites";

export const useFavorites = create<{ slugs: readonly string[] }>(() => ({ slugs: [] }));

function save(slugs: readonly string[]): void {
  useFavorites.setState({ slugs });
  void writePersisted(STORAGE_KEY, { slugs });
}

export async function loadFavorites(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, Schema).catch(() => undefined);
  useFavorites.setState({ slugs: [...new Set((stored?.slugs ?? []).map((s) => s.toLowerCase()))] });
}

export function isFavorite(slug: string): boolean {
  return useFavorites.getState().slugs.includes(slug.toLowerCase());
}

/** Stars or unstars a channel; a new favorite goes to the end of the list. */
export function toggleFavorite(slug: string): void {
  const key = slug.toLowerCase();
  const { slugs } = useFavorites.getState();
  save(slugs.includes(key) ? slugs.filter((s) => s !== key) : [...slugs, key]);
}

export function setFavoriteOrder(slugs: readonly string[]): void {
  save(slugs);
}
