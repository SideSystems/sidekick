import { beforeEach, describe, expect, it, vi } from "vitest";

const persisted = vi.hoisted(() => ({ read: undefined as unknown }));
vi.mock("@/lib/persist", () => ({
  readPersisted: vi.fn(async () => persisted.read),
  writePersisted: vi.fn(async () => undefined),
  followPersisted: vi.fn(),
}));

import { addPicture, loadSidePicker, removePicture, renamePicture, searchPictures, toggleFavorite, useSidePicker } from "./store";

const pictures = () => useSidePicker.getState().pictures;

beforeEach(() => {
  persisted.read = undefined;
  useSidePicker.setState({ pictures: [], loaded: true });
});

describe("addPicture", () => {
  it("adds a picture that is not a favourite", () => {
    addPicture("https://i.imgur.com/a.png", "Cat");
    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]).toMatchObject({ url: "https://i.imgur.com/a.png", name: "Cat", favorite: false });
  });

  it("keeps one entry per URL and updates its name", () => {
    addPicture("https://i.imgur.com/a.png", "Cat");
    const first = pictures()[0]!;
    toggleFavorite(first.id);
    addPicture("https://i.imgur.com/a.png", "Kitty");
    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]).toMatchObject({ id: first.id, name: "Kitty", favorite: true, addedAt: first.addedAt });
    addPicture("https://i.imgur.com/a.png", "");
    expect(pictures()[0]!.name).toBe("Kitty");
  });
});

describe("editing", () => {
  it("changes only the picture with that id", () => {
    addPicture("https://i.imgur.com/a.png", "A");
    addPicture("https://i.imgur.com/b.png", "B");
    const [a, b] = pictures() as [ReturnType<typeof pictures>[number], ReturnType<typeof pictures>[number]];
    renamePicture(a.id, "Alpha");
    toggleFavorite(a.id);
    expect(pictures().find((p) => p.id === a.id)).toMatchObject({ name: "Alpha", favorite: true });
    expect(pictures().find((p) => p.id === b.id)).toMatchObject({ name: "B", favorite: false });
    removePicture(a.id);
    expect(pictures().map((p) => p.id)).toEqual([b.id]);
  });
});

describe("searchPictures", () => {
  const list = [
    { id: "1", url: "u1", name: "Kočička", favorite: false, addedAt: 1 },
    { id: "2", url: "u2", name: "Pes", favorite: false, addedAt: 3 },
    { id: "3", url: "u3", name: "kocour", favorite: true, addedAt: 2 },
  ];

  it("ignores case and diacritics", () => {
    expect(searchPictures(list, "KOCIC").map((p) => p.id)).toEqual(["1"]);
  });

  it("returns everything newest first for an empty query", () => {
    expect(searchPictures(list, "  ").map((p) => p.id)).toEqual(["2", "3", "1"]);
  });
});

describe("loadSidePicker", () => {
  it("starts empty when the stored data is corrupt or missing", async () => {
    useSidePicker.setState({ pictures: [], loaded: false });
    persisted.read = undefined;
    await loadSidePicker();
    expect(pictures()).toEqual([]);
    expect(useSidePicker.getState().loaded).toBe(true);
  });

  it("loads what was stored", async () => {
    persisted.read = { pictures: [{ id: "x", url: "u", name: "n", favorite: true, addedAt: 5 }] };
    await loadSidePicker();
    expect(pictures()).toHaveLength(1);
  });
});
