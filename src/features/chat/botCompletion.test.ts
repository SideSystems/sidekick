import { describe, expect, it } from "vitest";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import { botCompletionFor } from "./botCompletion";

const command = (name: string, aliases: string[] = []): ChannelCommand => ({
  name,
  aliases,
  reply: "",
  sources: ["botrix"],
  modOnly: false,
  cost: null,
  cooldownS: null,
});
const LIST = [command("dc"), command("discord"), command("points", ["body"])];

describe("botCompletionFor", () => {
  it("opens on a bang at the start and lists what fits", () => {
    expect(botCompletionFor("!", LIST, 6)?.matches.map((c) => c.name)).toEqual(["dc", "points", "discord"]);
    expect(botCompletionFor("!d", LIST, 6)).toMatchObject({ query: "d", start: 0 });
    expect(botCompletionFor("!d", LIST, 6)?.matches.map((c) => c.name)).toEqual(["dc", "discord"]);
  });

  it("finds a command by its alias", () => {
    expect(botCompletionFor("!bo", LIST, 6)?.matches.map((c) => c.name)).toEqual(["points"]);
  });

  it("stays shut away from the start of the message, after a space, or inside a /command", () => {
    expect(botCompletionFor("a!d", LIST, 6)).toBeNull();
    expect(botCompletionFor("hello !d", LIST, 6)).toBeNull();
    expect(botCompletionFor("!dc ", LIST, 6)).toBeNull();
    expect(botCompletionFor("/timeout !d", LIST, 6)).toBeNull();
    expect(botCompletionFor("!!d", LIST, 6)).toBeNull();
  });

  it("stays shut when nothing fits or the channel has no commands", () => {
    expect(botCompletionFor("!zzz", LIST, 6)).toBeNull();
    expect(botCompletionFor("!d", [], 6)).toBeNull();
  });

  it("needs no list for a name typed out in full unless another command continues it", () => {
    expect(botCompletionFor("!points", LIST, 6)).toBeNull();
    expect(botCompletionFor("!dc", LIST, 6)).toBeNull();
    expect(botCompletionFor("!dc", [...LIST, command("dcbot")], 6)?.matches.map((c) => c.name)).toEqual(["dc", "dcbot"]);
  });

  it("respects the limit and the case typed", () => {
    expect(botCompletionFor("!", LIST, 2)?.matches).toHaveLength(2);
    expect(botCompletionFor("!DI", LIST, 6)?.matches.map((c) => c.name)).toEqual(["discord"]);
  });
});
