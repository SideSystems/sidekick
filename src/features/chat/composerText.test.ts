import { describe, expect, it } from "vitest";
import { completionAt, matchChatters, replaceRange, tabCompletionAt } from "./composerText";

describe("completionAt", () => {
  it("completes emotes after a colon and users after @", () => {
    expect(completionAt("lol :kek", 8)).toEqual({ kind: "emote", query: "kek", start: 4, end: 8 });
    expect(completionAt("hi @an", 6)).toEqual({ kind: "user", query: "an", start: 3, end: 6 });
  });

  it("suggests emotes for a plain word of two or more letters", () => {
    expect(completionAt("gg KE", 5)).toEqual({ kind: "emote", query: "KE", start: 3, end: 5, bare: true });
    expect(completionAt("gg K", 4)).toBeNull();
  });

  it("waits for enough letters and ignores finished words", () => {
    expect(completionAt(":k", 2)).toBeNull();
    expect(completionAt("@", 1)).toBeNull();
    expect(completionAt(":kek ", 5)).toBeNull();
  });
});

describe("tabCompletionAt", () => {
  it("uses the bare word at the caret", () => {
    expect(tabCompletionAt("gg KE", 5)).toEqual({ kind: "emote", query: "KE", start: 3, end: 5 });
    expect(tabCompletionAt("gg ", 3)).toBeNull();
  });
});

describe("replaceRange", () => {
  it("inserts as a separate word with a trailing space", () => {
    expect(replaceRange("lol :kek", 4, 8, "KEKW")).toEqual({ text: "lol KEKW ", caret: 9 });
    expect(replaceRange("hello", 5, 5, "KEKW")).toEqual({ text: "hello KEKW ", caret: 11 });
    expect(replaceRange("a b", 1, 1, "X")).toEqual({ text: "a X b", caret: 4 });
  });
});

describe("matchChatters", () => {
  it("returns recent distinct speakers matching the prefix", () => {
    expect(matchChatters(["anna", "Bob", "Andy", "anna"], "an", 5)).toEqual(["anna", "Andy"]);
  });
});
