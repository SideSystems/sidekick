import { z } from "zod";
import { create } from "zustand";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";

const PictureSchema = z.object({
  id: z.string(),
  /** What the user pasted: page links (Tenor, Giphy, ctrlv) are resolved when the picture is shown. */
  url: z.string(),
  name: z.string(),
  favorite: z.boolean(),
  addedAt: z.number(),
});

const SidePickerSchema = z.object({ pictures: z.array(PictureSchema) });

export type SavedPicture = z.infer<typeof PictureSchema>;

const STORAGE_KEY = "sidepicker";

export const useSidePicker = create<{ pictures: SavedPicture[]; loaded: boolean }>(() => ({ pictures: [], loaded: false }));

function persist(): void {
  void writePersisted(STORAGE_KEY, { pictures: useSidePicker.getState().pictures });
}

function update(change: (pictures: SavedPicture[]) => SavedPicture[]): void {
  useSidePicker.setState((s) => ({ pictures: change(s.pictures) }));
  persist();
}

export async function loadSidePicker(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, SidePickerSchema).catch(() => undefined);
  useSidePicker.setState({ pictures: stored?.pictures ?? [], loaded: true });
  followPersisted(STORAGE_KEY, SidePickerSchema, ({ pictures }) => useSidePicker.setState({ pictures }));
}

/** Saves a picture; the same URL again only updates its name (an empty name keeps the old one). */
export function addPicture(url: string, name: string): void {
  update((pictures) => {
    const known = pictures.find((p) => p.url === url);
    if (known) return pictures.map((p) => (p === known ? { ...p, name: name.trim() || p.name } : p));
    return [...pictures, { id: crypto.randomUUID(), url, name: name.trim(), favorite: false, addedAt: Date.now() }];
  });
}

export const renamePicture = (id: string, name: string): void =>
  update((ps) => ps.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)));

/** Points a picture at a new link, unless its link changed since it was `from`. */
export const setPictureUrl = (id: string, from: string, url: string): void =>
  update((ps) => ps.map((p) => (p.id === id && p.url === from ? { ...p, url } : p)));

export const toggleFavorite = (id: string): void => update((ps) => ps.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)));

export const removePicture = (id: string): void => update((ps) => ps.filter((p) => p.id !== id));

const fold = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Pictures whose name contains the query (ignoring case and diacritics), newest first. */
export function searchPictures(pictures: readonly SavedPicture[], query: string): SavedPicture[] {
  const needle = fold(query.trim());
  return pictures.filter((p) => fold(p.name).includes(needle)).sort((a, b) => b.addedAt - a.addedAt);
}
