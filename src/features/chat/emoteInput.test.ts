import { describe, expect, it } from "vitest";
import { runsToText, sameRuns, textToRuns, type InputRun } from "./emoteInput";

const emotes = new Set(["KEKW", "LUL", "Clap"]);
const isEmote = (name: string) => emotes.has(name);

describe("textToRuns", () => {
  it("turns finished emote names into images", () => {
    expect(textToRuns("hi KEKW there", isEmote)).toEqual([
      { type: "text", text: "hi " },
      { type: "emote", name: "KEKW" },
      { type: "text", text: " there" },
    ]);
  });

  it("leaves the word being typed as text", () => {
    expect(textToRuns("hi KEKW", isEmote)).toEqual([{ type: "text", text: "hi KEKW" }]);
  });

  it("keeps a word that already was an image, even at the end", () => {
    expect(textToRuns("hi KEKW", isEmote, new Set([3]))).toEqual([
      { type: "text", text: "hi " },
      { type: "emote", name: "KEKW" },
    ]);
  });

  it("only matches whole, exact names", () => {
    expect(textToRuns("KEKWait kekw ", isEmote)).toEqual([{ type: "text", text: "KEKWait kekw " }]);
  });
});

describe("runsToText", () => {
  it("is the inverse of textToRuns", () => {
    const text = "LUL hi  Clap Clap end ";
    const runs = textToRuns(text, isEmote);
    expect(runsToText(runs).text).toBe(text);
  });

  it("keeps emotes separate words when a neighbouring space was deleted", () => {
    const runs: InputRun[] = [
      { type: "text", text: "a" },
      { type: "emote", name: "LUL" },
      { type: "emote", name: "KEKW" },
      { type: "text", text: "b" },
    ];
    const { text, emoteStarts } = runsToText(runs);
    expect(text).toBe("a LUL KEKW b");
    expect([...emoteStarts]).toEqual([2, 6]);
  });

  it("normalises the spaces a contenteditable inserts", () => {
    expect(runsToText([{ type: "text", text: "hi there\n" }]).text).toBe("hi there ");
  });
});

it("sameRuns compares by content", () => {
  expect(
    sameRuns(textToRuns("LUL x", isEmote), [
      { type: "emote", name: "LUL" },
      { type: "text", text: " x" },
    ]),
  ).toBe(true);
  expect(sameRuns([{ type: "text", text: "a" }], [{ type: "text", text: "b" }])).toBe(false);
});
