import { describe, expect, it } from "vitest";
import {
  MOD_COMMAND_HELP,
  tabStep,
  argumentPresets,
  commandGhosts,
  commandParams,
  categoryQuery,
  commandArgumentAt,
  commandCompletionFor,
  commandMarks,
  commandUsageAt,
  parseDuration,
  parseModCommand,
  suggestModCommands,
} from "./modCommands";

describe("parseDuration", () => {
  it("reads minutes and units, clamped to Kick's range", () => {
    expect(parseDuration("10")).toBe(10);
    expect(parseDuration("10m")).toBe(10);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1d")).toBe(1440);
    expect(parseDuration("1w")).toBe(10_080);
    expect(parseDuration("30s")).toBe(1);
    expect(parseDuration("999w")).toBe(10_080);
    expect(parseDuration("0")).toBe(1);
  });

  it("rejects what is not a duration", () => {
    expect(parseDuration("spam")).toBeNull();
    expect(parseDuration("10x")).toBeNull();
    expect(parseDuration("")).toBeNull();
  });
});

describe("parseModCommand", () => {
  it("leaves ordinary messages and unknown commands alone", () => {
    expect(parseModCommand("hello /ban")).toBeNull();
    expect(parseModCommand("/shrug")).toBeNull();
    expect(parseModCommand("/raid someone")).toBeNull();
  });

  it("times out with or without a length and a reason", () => {
    expect(parseModCommand("/timeout foo")).toEqual({ kind: "timeout", username: "foo", minutes: null, reason: null });
    expect(parseModCommand("/timeout @Foo 5m stop spamming")).toEqual({
      kind: "timeout",
      username: "Foo",
      minutes: 5,
      reason: "stop spamming",
    });
    // Not a duration: it all is the reason.
    expect(parseModCommand("/TIMEOUT foo being rude")).toEqual({ kind: "timeout", username: "foo", minutes: null, reason: "being rude" });
  });

  it("bans, unbans, deletes and clears", () => {
    expect(parseModCommand("/ban foo bad link")).toEqual({ kind: "ban", username: "foo", reason: "bad link" });
    expect(parseModCommand("/ban foo")).toEqual({ kind: "ban", username: "foo", reason: null });
    expect(parseModCommand("/unban foo")).toEqual({ kind: "unban", username: "foo" });
    expect(parseModCommand("/untimeout foo")).toEqual({ kind: "unban", username: "foo" });
    expect(parseModCommand("/delete foo")).toEqual({ kind: "delete", username: "foo" });
    expect(parseModCommand("/clear")).toEqual({ kind: "clear" });
  });

  it("explains a command that cannot run", () => {
    expect(parseModCommand("/ban")).toMatchObject({ kind: "usage" });
    expect(parseModCommand("/unban foo extra")).toMatchObject({ kind: "usage" });
    expect(parseModCommand("/clear now")).toMatchObject({ kind: "usage" });
    expect(parseModCommand("/ban foo " + "x".repeat(101))).toMatchObject({ kind: "usage" });
    expect(parseModCommand("/ban a/b")).toMatchObject({ kind: "usage" });
  });
});

describe("suggestModCommands", () => {
  it("lists the commands that start like the typed word, only before a space", () => {
    expect(suggestModCommands("/").map((h) => h.name)).toContain("timeout");
    expect(suggestModCommands("/un").map((h) => h.name)).toEqual(["unban", "untimeout"]);
    expect(suggestModCommands("/ban foo")).toEqual([]);
    expect(suggestModCommands("hi")).toEqual([]);
  });
});

describe("poll, prediction and category commands", () => {
  it("reads /poll, /prediction and /polldelete, which take no arguments", () => {
    expect(parseModCommand("/poll")).toEqual({ kind: "poll" });
    expect(parseModCommand("/prediction")).toEqual({ kind: "prediction" });
    expect(parseModCommand("/polldelete")).toEqual({ kind: "polldelete" });
    expect(parseModCommand("/poll now")).toMatchObject({ kind: "usage" });
  });

  it("reads the whole rest of a /category line as the name", () => {
    expect(parseModCommand("/category Just Chatting")).toEqual({ kind: "category", name: "Just Chatting" });
    expect(parseModCommand("/category   Grand Theft Auto V ")).toEqual({ kind: "category", name: "Grand Theft Auto V" });
    expect(parseModCommand("/category")).toMatchObject({ kind: "usage" });
  });

  it("finds what is being typed after /category", () => {
    expect(categoryQuery("/category just ch")).toBe("just ch");
    expect(categoryQuery("/category")).toBeNull();
    expect(categoryQuery("/category   ")).toBeNull();
    expect(categoryQuery("hello /category x")).toBeNull();
  });

  it("lists the new commands for the suggestion strip", () => {
    expect(suggestModCommands("/p").map((c) => c.name)).toEqual(["poll", "polldelete", "prediction"]);
    expect(suggestModCommands("/cat").map((c) => c.name)).toEqual(["category"]);
  });
});

describe("chat mode, title, clip and user commands", () => {
  it("turns the chat modes on and off", () => {
    expect(parseModCommand("/emoteonly on")).toEqual({ kind: "mode", mode: "emoteonly", on: true, value: null });
    expect(parseModCommand("/SUBONLY off")).toEqual({ kind: "mode", mode: "subonly", on: false, value: null });
    expect(parseModCommand("/slow on")).toEqual({ kind: "mode", mode: "slow", on: true, value: null });
    expect(parseModCommand("/slow on 30")).toEqual({ kind: "mode", mode: "slow", on: true, value: 30 });
    expect(parseModCommand("/followonly on 10m")).toEqual({ kind: "mode", mode: "followonly", on: true, value: 10 });
    expect(parseModCommand("/followonly on 2h")).toEqual({ kind: "mode", mode: "followonly", on: true, value: 120 });
    expect(parseModCommand("/followonly off")).toEqual({ kind: "mode", mode: "followonly", on: false, value: null });
  });

  it("says how to use a mode command that cannot run", () => {
    for (const bad of [
      "/slow",
      "/slow maybe",
      "/slow on 0",
      "/slow on 121",
      "/slow on 5 6",
      "/emoteonly",
      "/emoteonly on off",
      "/followonly on soon",
    ]) {
      expect(parseModCommand(bad)?.kind, bad).toBe("usage");
    }
  });

  it("reads the whole rest of the line as a title", () => {
    expect(parseModCommand("/title Ranked all night")).toEqual({ kind: "title", title: "Ranked all night" });
    expect(parseModCommand("/title")?.kind).toBe("usage");
    expect(parseModCommand(`/title ${"x".repeat(101)}`)?.kind).toBe("usage");
  });

  it("makes a clip of a given length and title, or of neither", () => {
    expect(parseModCommand("/clip", { moderator: false })).toEqual({ kind: "clip", duration: null, title: null });
    expect(parseModCommand("/clip 45", { moderator: false })).toEqual({ kind: "clip", duration: 45, title: null });
    expect(parseModCommand("/clip big play", { moderator: false })).toEqual({ kind: "clip", duration: null, title: "big play" });
    expect(parseModCommand("/clip 20 big play", { moderator: false })).toEqual({ kind: "clip", duration: 20, title: "big play" });
    expect(parseModCommand("/clip 5", { moderator: false })?.kind).toBe("usage");
    expect(parseModCommand("/clip 999", { moderator: false })?.kind).toBe("usage");
    expect(parseModCommand(`/clip ${"t".repeat(51)}`, { moderator: false })?.kind).toBe("usage");
  });

  it("opens a user's card", () => {
    expect(parseModCommand("/user @NightOwl")).toEqual({ kind: "user", username: "NightOwl" });
    expect(parseModCommand("/user")?.kind).toBe("usage");
  });

  it("leaves a moderator's commands to a viewer, who sends them as text", () => {
    for (const text of ["/ban x", "/slow on", "/title hi", "/clear", "/user x", "/poll"]) {
      expect(parseModCommand(text, { moderator: false }), text).toBeNull();
    }
    expect(suggestModCommands("/", false).map((c) => c.name)).toEqual(["clip"]);
    expect(suggestModCommands("/s", false)).toEqual([]);
    expect(suggestModCommands("/s").map((c) => c.name)).toEqual(["slow", "subonly"]);
  });
});

describe("commandUsageAt", () => {
  const active = (text: string, moderator = true) =>
    commandUsageAt(text, moderator)
      ?.parts.filter((p) => p.active)
      .map((p) => p.text);

  it("shows nothing until the name is followed by a space", () => {
    expect(commandUsageAt("/timeout")).toBeNull();
    expect(commandUsageAt("hello /timeout x")).toBeNull();
    expect(commandUsageAt("/shrug x")).toBeNull();
  });

  it("marks the argument that is being typed", () => {
    expect(active("/timeout ")).toEqual(["user"]);
    expect(active("/timeout bob")).toEqual(["user"]);
    expect(active("/timeout bob ")).toEqual(["[10m]"]);
    expect(active("/timeout bob 10")).toEqual(["[10m]"]);
    expect(active("/timeout bob 10m ")).toEqual(["[reason]"]);
    expect(active("/slow ")).toEqual(["on|off"]);
    expect(active("/slow on ")).toEqual(["[seconds]"]);
  });

  it("skips an optional argument that was left out", () => {
    expect(active("/timeout bob spamming")).toEqual(["[reason]"]);
    expect(active("/clip ")).toEqual(["[seconds]"]);
    expect(active("/clip big play")).toEqual(["[title]"]);
    expect(active("/clip 30 ")).toEqual(["[title]"]);
  });

  it("keeps the last argument marked while it runs on, and marks nothing for a command without any", () => {
    expect(active("/title Ranked all night with the squad")).toEqual(["text"]);
    expect(active("/ban bob one two three four")).toEqual(["[reason]"]);
    expect(active("/clear ")).toEqual([]);
  });

  it("keeps a viewer to the commands they may use", () => {
    expect(commandUsageAt("/ban bob ", false)).toBeNull();
    expect(commandUsageAt("/clip ", false)?.name).toBe("clip");
  });
});

describe("commandMarks", () => {
  /** The marked pieces of the text, as strings, with their kind. */
  const marked = (text: string, moderator = true) => commandMarks(text, moderator).map((m) => `${m.kind}:${text.slice(m.start, m.end)}`);

  it("marks nothing for a plain message or a command that is not ours", () => {
    expect(marked("hello /ban bob")).toEqual([]);
    expect(marked("/shrug hi")).toEqual([]);
    expect(marked("")).toEqual([]);
  });

  it("marks the name, then each argument", () => {
    expect(marked("/timeout")).toEqual(["name:/timeout"]);
    expect(marked("/timeout bob 10m")).toEqual(["name:/timeout", "arg:bob", "arg:10m"]);
    expect(marked("/slow on 30")).toEqual(["name:/slow", "arg:on", "arg:30"]);
  });

  it("marks a free-text argument as one piece", () => {
    expect(marked("/timeout bob 10m too much spam")).toEqual(["name:/timeout", "arg:bob", "arg:10m", "arg:too much spam"]);
    expect(marked("/timeout bob spamming a lot")).toEqual(["name:/timeout", "arg:bob", "arg:spamming a lot"]);
    expect(marked("/title Ranked all night")).toEqual(["name:/title", "arg:Ranked all night"]);
    expect(marked("/clip 30 big play")).toEqual(["name:/clip", "arg:30", "arg:big play"]);
    expect(marked("/clip big play")).toEqual(["name:/clip", "arg:big play"]);
  });

  it("keeps the offsets of text that starts with spaces or has several", () => {
    const text = "  /ban   bob  reason here";
    const marks = commandMarks(text);
    expect(marks.map((m) => text.slice(m.start, m.end))).toEqual(["/ban", "bob", "reason here"]);
  });

  it("marks only a command the viewer may use, and no argument for one that takes none", () => {
    expect(marked("/ban bob", false)).toEqual([]);
    expect(marked("/clip 20", false)).toEqual(["name:/clip", "arg:20"]);
    expect(marked("/clear now")).toEqual(["name:/clear"]);
  });
});

describe("commandArgumentAt", () => {
  const at = (text: string, moderator = true) => {
    const argument = commandArgumentAt(text, moderator);
    return argument && { index: argument.index, kind: argument.kind, word: argument.word.text };
  };

  it("is null until the name is followed by a space, and for what is not a command", () => {
    expect(at("/timeout")).toBeNull();
    expect(at("hello /timeout bob")).toBeNull();
    expect(at("/clear ")).toBeNull();
    expect(at("/ban bob", false)).toBeNull();
  });

  it("says which argument is being typed, and what it is", () => {
    expect(at("/timeout ")).toEqual({ index: 0, kind: "user", word: "" });
    expect(at("/timeout bo")).toEqual({ index: 0, kind: "user", word: "bo" });
    expect(at("/timeout bob ")).toEqual({ index: 1, kind: "timeout-length", word: "" });
    expect(at("/timeout bob 1")).toEqual({ index: 1, kind: "timeout-length", word: "1" });
    expect(at("/timeout bob 10m ")).toEqual({ index: 2, kind: null, word: "" });
    expect(at("/slow ")).toEqual({ index: 0, kind: "on-off", word: "" });
    expect(at("/slow on ")).toEqual({ index: 1, kind: "slow-seconds", word: "" });
    expect(at("/clip ", false)).toEqual({ index: 0, kind: "clip-seconds", word: "" });
  });

  it("gives the place of the word being typed", () => {
    const text = "/timeout bo";
    const argument = commandArgumentAt(text);
    expect(text.slice(argument?.word.start, argument?.word.end)).toBe("bo");
    const empty = commandArgumentAt("/timeout bob ");
    expect(empty?.word).toEqual({ start: 13, end: 13, text: "" });
  });
});

describe("argumentPresets", () => {
  it("offers the usual values that fit what is typed", () => {
    expect(argumentPresets(commandArgumentAt("/timeout bob "))).toEqual(["1m", "5m", "10m", "30m", "1h", "1d", "1w"]);
    expect(argumentPresets(commandArgumentAt("/timeout bob 1"))).toEqual(["1m", "10m", "1h", "1d", "1w"]);
    expect(argumentPresets(commandArgumentAt("/slow o"))).toEqual(["on", "off"]);
    expect(argumentPresets(commandArgumentAt("/slow on "))).toEqual(["3", "5", "10", "30", "60"]);
  });

  it("offers nothing for a name, for free text, or outside a command", () => {
    expect(argumentPresets(commandArgumentAt("/timeout bo"))).toEqual([]);
    expect(argumentPresets(commandArgumentAt("/timeout bob 10m spam "))).toEqual([]);
    expect(argumentPresets(null)).toEqual([]);
  });
});

describe("commandCompletionFor", () => {
  it("lists the commands that fit the name being typed", () => {
    const all = commandCompletionFor("/");
    expect(all?.kind).toBe("command");
    const sl = commandCompletionFor("/sl");
    expect(sl).toMatchObject({ kind: "command", query: "sl", start: 0 });
    expect(sl?.kind === "command" && sl.commands.map((c) => c.name)).toEqual(["slow"]);
    expect(commandCompletionFor("  /sl")).toMatchObject({ start: 2 });
  });

  it("offers a viewer only their own command", () => {
    const viewer = commandCompletionFor("/", false);
    expect(viewer?.kind === "command" && viewer.commands.map((c) => c.name)).toEqual(["clip"]);
    expect(commandCompletionFor("/sl", false)).toBeUndefined();
  });

  it("leaves a plain message and an unknown command to the emotes", () => {
    expect(commandCompletionFor("hello")).toBeUndefined();
    expect(commandCompletionFor("/shrug")).toBeUndefined();
    expect(commandCompletionFor("/shrug and ")).toBeUndefined();
  });

  it("needs no list for a command without arguments typed out in full", () => {
    expect(commandCompletionFor("/clear")).toBeNull();
    // /poll is also the start of /polldelete, and /timeout takes arguments: both keep their list.
    expect(commandCompletionFor("/poll")?.kind).toBe("command");
    expect(commandCompletionFor("/timeout")?.kind).toBe("command");
  });

  it("offers chatters for a name argument", () => {
    expect(commandCompletionFor("/timeout ")).toEqual({ kind: "user", query: "", start: 9 });
    expect(commandCompletionFor("/ban @bo")).toEqual({ kind: "user", query: "bo", start: 5 });
  });

  it("offers the usual values for the other arguments, and nothing for free text", () => {
    const after = commandCompletionFor("/timeout bob 1");
    expect(after).toMatchObject({ kind: "value", query: "1", start: 13 });
    expect(after?.kind === "value" && after.values).toEqual(["1m", "10m", "1h", "1d", "1w"]);
    expect(commandCompletionFor("/slow ")).toMatchObject({ kind: "value", values: ["on", "off"] });
    expect(commandCompletionFor("/timeout bob 10m too much")).toBeNull();
    expect(commandCompletionFor("/title Ranked ")).toBeNull();
  });
});

describe("a command with a fixed number of arguments, once they are all there", () => {
  it("offers nothing more and shows no hint, so Enter sends it", () => {
    for (const done of ["/user bob ", "/unban bob ", "/delete bob ", "/subonly on ", "/slow on 30 ", "/followonly on 10m "]) {
      expect(commandCompletionFor(done), done).toBeNull();
      expect(commandUsageAt(done), done).toBeNull();
      expect(commandArgumentAt(done)?.kind, done).toBeNull();
    }
  });

  it("still helps while its last argument is being typed", () => {
    expect(commandCompletionFor("/user bo")).toMatchObject({ kind: "user", query: "bo" });
    expect(
      commandUsageAt("/user bo")
        ?.parts.filter((p) => p.active)
        .map((p) => p.text),
    ).toEqual(["name"]);
    expect(commandCompletionFor("/slow on 3")).toMatchObject({ kind: "value", values: ["3", "30"] });
  });

  it("keeps helping with a free-text last argument, however long it runs", () => {
    expect(
      commandUsageAt("/ban bob ")
        ?.parts.filter((p) => p.active)
        .map((p) => p.text),
    ).toEqual(["[reason]"]);
    expect(
      commandUsageAt("/ban bob one two three four ")
        ?.parts.filter((p) => p.active)
        .map((p) => p.text),
    ).toEqual(["[reason]"]);
    expect(
      commandUsageAt("/title Ranked all night ")
        ?.parts.filter((p) => p.active)
        .map((p) => p.text),
    ).toEqual(["text"]);
    expect(commandCompletionFor("/timeout bob ")).toMatchObject({ kind: "value" });
  });
});

describe("command arguments as pills", () => {
  it("names as many arguments as the usage line has", () => {
    for (const help of MOD_COMMAND_HELP) {
      expect(commandParams(help.name).length, help.name).toBe(help.usage.split(" ").length - 1);
    }
  });

  it("shows the required arguments still to come, and keeps the optional ones behind +N more", () => {
    expect(commandGhosts("/timeout ")).toEqual({ pills: [{ label: "user", active: true }], more: 2 });
    expect(commandGhosts("/timeout bob ")).toEqual({ pills: [], more: 2 });
    expect(commandGhosts("/timeout bob 10m ")).toEqual({ pills: [], more: 1 });
    expect(commandGhosts("/slow ")).toEqual({ pills: [{ label: "on|off", active: true }], more: 1 });
    expect(commandGhosts("/title ")).toEqual({ pills: [{ label: "text", active: true }], more: 0 });
  });

  it("has no active pill while a word is being typed, and shows what comes after it", () => {
    expect(commandGhosts("/timeout bo")).toEqual({ pills: [], more: 2 });
    expect(commandGhosts("/ban bob")).toEqual({ pills: [], more: 1 });
  });

  it("has none when nothing is left, or outside a command", () => {
    expect(commandGhosts("/ban bob why")).toBeNull();
    expect(commandGhosts("/user bob")).toBeNull();
    expect(commandGhosts("/user bob ")).toBeNull();
    expect(commandGhosts("/clear ")).toBeNull();
    expect(commandGhosts("/timeout")).toBeNull();
    expect(commandGhosts("hello")).toBeNull();
    expect(commandGhosts("/ban bob ", false)).toBeNull();
  });

  it("marks the argument being typed, and the one a space has ended no more", () => {
    const activeOf = (text: string) =>
      commandMarks(text)
        .filter((m) => m.active)
        .map((m) => text.slice(m.start, m.end));
    expect(activeOf("/timeout bob 10m")).toEqual(["10m"]);
    expect(activeOf("/timeout bob 10m ")).toEqual([]);
    expect(activeOf("/timeout")).toEqual([]);
  });

  it("tells the argument being typed in the usage view", () => {
    expect(commandUsageAt("/timeout ")?.param).toMatchObject({ name: "user" });
    expect(commandUsageAt("/timeout bob ")?.param).toMatchObject({ name: "length", optional: true });
    expect(commandUsageAt("/clear ")?.param).toBeNull();
  });
});

describe("argument labels", () => {
  const labels = (text: string) => commandMarks(text).map((m) => m.label ?? null);

  it("names each argument's pill, and not the command's", () => {
    expect(labels("/timeout bob 10m too much spam")).toEqual([null, "user", "length", "reason"]);
    expect(labels("/slow on 30")).toEqual([null, "on|off", "seconds"]);
  });

  it("names a skipped optional argument by the one the words belong to", () => {
    expect(labels("/timeout bob spamming a lot")).toEqual([null, "user", "reason"]);
    expect(labels("/clip big play")).toEqual([null, "title"]);
  });
});

describe("Tab through the arguments", () => {
  it("opens an optional argument, then skips it for the next, as far as there are any", () => {
    expect(commandGhosts("/timeout bob ", true, 1)).toEqual({ pills: [{ label: "length", active: true }], more: 1 });
    expect(commandGhosts("/timeout bob ", true, 2)).toEqual({ pills: [{ label: "reason", active: true }], more: 0 });
    expect(commandUsageAt("/timeout bob ", true, 2)?.param).toMatchObject({ name: "reason" });
    expect(commandArgumentAt("/timeout bob ", true, 2)).toMatchObject({ index: 2, kind: null });
    expect(commandCompletionFor("/timeout bob ", true, 1)).toMatchObject({ kind: "value" });
    expect(commandCompletionFor("/timeout bob ", true, 2)).toBeNull();
  });

  it("ends a word with a space and moves to the next argument, opening it when it is optional", () => {
    expect(tabStep("/timeout bob")).toEqual({ kind: "space", tabbed: 1 });
    expect(tabStep("/timeout bob 10m")).toEqual({ kind: "space", tabbed: 1 });
    expect(tabStep("/slow on")).toEqual({ kind: "space", tabbed: 1 });
    expect(tabStep("/clip 30")).toEqual({ kind: "space", tabbed: 1 });
  });

  it("opens, then skips an empty optional argument", () => {
    expect(tabStep("/timeout bob ")).toEqual({ kind: "reveal", tabbed: 1 });
    expect(tabStep("/timeout bob ", true, 1)).toEqual({ kind: "skip", tabbed: 2 });
    expect(tabStep("/clip ")).toEqual({ kind: "reveal", tabbed: 1 });
  });

  it("stops where there is nothing to move on to", () => {
    expect(tabStep("/timeout bob 10m too much spam")).toEqual({ kind: "stop" });
    expect(tabStep("/timeout bob ", true, 2)).toEqual({ kind: "stop" });
    expect(tabStep("/timeout ")).toEqual({ kind: "stop" });
    expect(tabStep("/user bob")).toEqual({ kind: "stop" });
    expect(tabStep("/title Ranked all night")).toEqual({ kind: "stop" });
    expect(tabStep("/slow on 30")).toEqual({ kind: "stop" });
  });

  it("does nothing outside a command", () => {
    expect(tabStep("hello ")).toBeNull();
    expect(tabStep("/ban bob ", false)).toBeNull();
    expect(tabStep("/timeout")).toBeNull();
  });
});

describe("free text continues", () => {
  it("shows no new pill after a space inside a title or a reason", () => {
    expect(commandGhosts("/title jen tak ")).toBeNull();
    expect(commandGhosts("/timeout bob 10m too much ")).toBeNull();
    expect(commandGhosts("/timeout bob spam ")).toBeNull();
    expect(commandGhosts("/clip big play ")).toBeNull();
  });

  it("still shows the next pill after a finished argument", () => {
    expect(commandGhosts("/timeout bob ")).not.toBeNull();
    expect(tabStep("/title jen tak ")).toEqual({ kind: "stop" });
  });
});

describe("marks keep a space inside free text", () => {
  it("includes the trailing space in the title's pill and keeps it active", () => {
    const marks = commandMarks("/title jen tak ");
    expect(marks[1]).toMatchObject({ kind: "arg", start: 7, end: 15, active: true });
  });

  it("leaves the space outside a finished argument", () => {
    expect(commandMarks("/timeout bob ")[1]).toMatchObject({ end: 12 });
  });
});
