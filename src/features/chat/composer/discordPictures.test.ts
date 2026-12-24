import { describe, expect, it, vi } from "vitest";
import type { PendingSave } from "@/features/sidepicker/pendingSave";
import { copyDiscordPictures, hasDiscordPicture } from "./discordPictures";

const A = "https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2&hm=3";
const B = "https://cdn.discordapp.com/attachments/1/2/b.png?ex=1&is=2&hm=3";
const saveOf = (link: string): PendingSave => ({ link, name: "pic", kind: "discord-image" });
const reupload = (link: string) => Promise.resolve(link === A ? "https://ctrlv.cz/a" : "https://ctrlv.cz/b");

describe("hasDiscordPicture", () => {
  it("finds one among the words", () => {
    expect(hasDiscordPicture(`look ${A}`)).toBe(true);
    expect(hasDiscordPicture("look https://example.com/a.png")).toBe(false);
  });
});

describe("copyDiscordPictures", () => {
  it("replaces every picture, and the link to save, with its copy", async () => {
    expect(await copyDiscordPictures(`${A} and ${B}`, saveOf(A), reupload)).toEqual({
      text: "https://ctrlv.cz/a and https://ctrlv.cz/b",
      save: { ...saveOf(A), link: "https://ctrlv.cz/a" },
      saveFailed: false,
    });
  });

  it("copies a picture that is in the message twice only once", async () => {
    const copy = vi.fn(reupload);
    expect((await copyDiscordPictures(`${A} ${A}`, null, copy)).text).toBe("https://ctrlv.cz/a https://ctrlv.cz/a");
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("leaves the message as typed when the picture to save cannot be copied", async () => {
    const copy = vi.fn(() => Promise.reject(new Error("offline")));
    expect(await copyDiscordPictures(`${A} ${B}`, saveOf(A), copy)).toEqual({ text: `${A} ${B}`, save: null, saveFailed: true });
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("keeps the long link of another picture that cannot be copied, and still copies the rest", async () => {
    const copy = (link: string) => (link === A ? Promise.reject(new Error("offline")) : reupload(link));
    expect(await copyDiscordPictures(`${A} ${B}`, null, copy)).toEqual({ text: `${A} https://ctrlv.cz/b`, save: null, saveFailed: false });
  });
});
