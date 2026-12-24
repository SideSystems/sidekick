import { describe, expect, it } from "vitest";
import type { Emote } from "@/kick/emotes";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import { botCompletionAt, commandCompletionAt, suggest, type CompletionSources } from "./findCompletion";

const emote = (name: string) => ({ name, source: "kick" }) as unknown as Emote;
const bot = (name: string) => ({ name, aliases: [] }) as unknown as ChannelCommand;

const sources: CompletionSources = {
  emotes: [emote("KEKW"), emote("KEKWait"), emote("catJAM")],
  chatters: () => ["anna", "Andy", "bob"],
  canModerate: true,
  bots: [bot("discord"), bot("drops")],
};
const word = { start: 0, end: 3 };

describe("suggest", () => {
  it("offers the emotes that contain what follows a colon", () => {
    expect(suggest({ kind: "emote", query: "jam", ...word }, sources)?.emotes.map((e) => e.name)).toEqual(["catJAM"]);
  });

  it("offers only emotes that start with a plain word, and none once it names the only one", () => {
    expect(suggest({ kind: "emote", query: "jam", bare: true, ...word }, sources)).toBeNull();
    expect(suggest({ kind: "emote", query: "cat", bare: true, ...word }, sources)?.emotes).toHaveLength(1);
    expect(suggest({ kind: "emote", query: "catJAM", bare: true, ...word }, sources)).toBeNull();
  });

  it("offers chatters, latest first, and none once a command's name is typed in full", () => {
    expect(suggest({ kind: "user", query: "an", ...word }, sources)?.users).toEqual(["Andy", "anna"]);
    expect(suggest({ kind: "user", query: "BOB", plain: true, ...word }, sources)).toBeNull();
    expect(suggest({ kind: "user", query: "bob", ...word }, sources)?.users).toEqual(["bob"]);
  });

  it("offers nothing without a word", () => expect(suggest(null, sources)).toBeNull());
});

describe("commandCompletionAt", () => {
  it("offers the commands that fit the name", () => {
    expect(commandCompletionAt("/timeo", 6, 0, sources)?.commands.map((c) => c.name)).toEqual(["timeout"]);
  });

  it("offers a chatter without the @ for the name", () => {
    const found = commandCompletionAt("/timeout an", 11, 0, sources);
    expect(found?.users).toEqual(["Andy", "anna"]);
    expect(found?.target).toEqual({ kind: "user", query: "an", start: 9, end: 11, plain: true });
  });

  it("offers the usual lengths after the name", () => {
    const found = commandCompletionAt("/timeout bob ", 13, 0, sources);
    expect(found?.target.kind).toBe("value");
    expect(found?.values.length).toBeGreaterThan(0);
  });

  it("is undefined for a text that is no command, so emotes still complete", () => {
    expect(commandCompletionAt("hello", 5, 0, sources)).toBeUndefined();
    expect(commandCompletionAt("/timeo", 6, 0, { ...sources, canModerate: false })).toBeUndefined();
  });
});

describe("botCompletionAt", () => {
  it("offers the bots' commands after !, short names first", () => {
    const found = botCompletionAt("!d", 2, sources);
    expect(found?.bots.map((c) => c.name)).toEqual(["drops", "discord"]);
    expect(found?.target).toEqual({ kind: "bot", query: "d", start: 0, end: 2 });
  });

  it("offers nothing in the middle of a message", () => expect(botCompletionAt("hi !d", 5, sources)).toBeNull());
});
