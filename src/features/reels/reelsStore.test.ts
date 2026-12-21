import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: async () => undefined, writePersisted: async () => undefined }));

const { addToFolder, moveSaved, createFolder, deleteFolder, saveReel, savedReels, toggleInFolder, unsaveReel, useReelsState } =
  await import("./reelsStore");

const reel = (id: string) => ({ clip: { id, title: id, sourceUrl: "https://clips.kick.com/x.m3u8" } as never, channelKey: "rivercat" });

describe("saved reels", () => {
  it("saves newest first, files into folders, and keeps the clips when a folder goes", () => {
    saveReel(reel("a"));
    saveReel(reel("b"));
    saveReel(reel("a"));
    expect(savedReels().map((r) => r.clip.id)).toEqual(["b", "a"]);

    const funny = createFolder("  Funny  ");
    expect(useReelsState.getState().folders).toEqual([{ id: funny, name: "Funny" }]);
    toggleInFolder("a", funny);
    expect(savedReels(funny).map((r) => r.clip.id)).toEqual(["a"]);
    toggleInFolder("a", funny);
    expect(savedReels(funny)).toEqual([]);

    toggleInFolder("b", funny);
    deleteFolder(funny);
    expect(useReelsState.getState().folders).toEqual([]);
    expect(savedReels().map((r) => [r.clip.id, r.folders])).toEqual([
      ["b", []],
      ["a", []],
    ]);

    saveReel(reel("c"));
    moveSaved("c", "a");
    expect(savedReels().map((r) => r.clip.id)).toEqual(["b", "a", "c"]);
    moveSaved("c", "b");
    expect(savedReels().map((r) => r.clip.id)).toEqual(["c", "b", "a"]);
    const later = createFolder("Later");
    addToFolder("a", later);
    addToFolder("a", later);
    expect(savedReels(later).map((r) => r.clip.id)).toEqual(["a"]);
    unsaveReel("c");

    unsaveReel("b");
    expect(savedReels().map((r) => r.clip.id)).toEqual(["a"]);
  });
});
