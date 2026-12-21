import { describe, expect, it } from "vitest";
import { parseBotrixCommands } from "./botrixCommands";
import { parseStreamElementsCommands } from "./streamElementsCommands";

// Rows as the two services answered for the channel rivercat on 2026-10-11.
describe("parseBotrixCommands", () => {
  it("reads a list of commands", () => {
    const list = parseBotrixCommands([
      { cmd: "dc", msg: "$(variable), 👉 https://discord.gg/cQ4wjZUkqj", mods: 0 },
      { cmd: "!Clear", msg: "Clears the queue", mods: 1 },
    ]);
    expect(list).toEqual([
      {
        name: "dc",
        aliases: [],
        reply: "$(variable), 👉 https://discord.gg/cQ4wjZUkqj",
        sources: ["botrix"],
        modOnly: false,
        cost: null,
        cooldownS: null,
      },
      { name: "clear", aliases: [], reply: "Clears the queue", sources: ["botrix"], modOnly: true, cost: null, cooldownS: null },
    ]);
  });

  it("has nothing for a channel Botrix does not know, or for anything that is no list", () => {
    expect(parseBotrixCommands({ error: true })).toEqual([]);
    expect(parseBotrixCommands(null)).toEqual([]);
    expect(parseBotrixCommands("x")).toEqual([]);
  });

  it("skips rows that do not fit, and names with spaces", () => {
    expect(
      parseBotrixCommands([{ msg: "no name" }, { cmd: 5 }, { cmd: "two words", msg: "x", mods: 0 }, { cmd: "ok", mods: 0 }]).map(
        (c) => c.name,
      ),
    ).toEqual(["ok"]);
  });
});

describe("parseStreamElementsCommands", () => {
  const row = (over: Record<string, unknown>) => ({
    cooldown: { user: 15, global: 5 },
    command: "adresa",
    aliases: [],
    enabled: true,
    hidden: false,
    cost: 0,
    type: "say",
    accessLevel: 100,
    reply: "Na Míčánce 32",
    ...over,
  });

  it("reads a command with its cooldown, cost and aliases", () => {
    const list = parseStreamElementsCommands([row({ aliases: ["!Address"], cost: 100 })]);
    expect(list).toEqual([
      {
        name: "adresa",
        aliases: ["address"],
        reply: "Na Míčánce 32",
        sources: ["streamelements"],
        modOnly: false,
        cost: 100,
        cooldownS: 15,
      },
    ]);
  });

  it("leaves out commands that are switched off or hidden", () => {
    expect(
      parseStreamElementsCommands([row({ command: "a", enabled: false }), row({ command: "b", hidden: true }), row({ command: "c" })]).map(
        (c) => c.name,
      ),
    ).toEqual(["c"]);
  });

  it("marks moderator access levels", () => {
    const list = parseStreamElementsCommands([
      row({ command: "all" }),
      row({ command: "sub", accessLevel: 300 }),
      row({ command: "mod", accessLevel: 400 }),
      row({ command: "smod", accessLevel: 500 }),
    ]);
    expect(list.map((c) => [c.name, c.modOnly])).toEqual([
      ["all", false],
      ["sub", false],
      ["mod", true],
      ["smod", true],
    ]);
  });

  it("has no cooldown or cost when they are zero, and survives odd fields", () => {
    const [only] = parseStreamElementsCommands([
      row({ cooldown: { user: 0, global: 0 } }),
      { command: "x", enabled: true, cooldown: "soon", cost: "free" },
    ]);
    expect(only).toMatchObject({ cost: null, cooldownS: null });
    expect(parseStreamElementsCommands([{ command: "x", enabled: true, cooldown: "soon", cost: "free" }])).toHaveLength(1);
  });

  it("has nothing for no list", () => {
    expect(parseStreamElementsCommands(null)).toEqual([]);
    expect(parseStreamElementsCommands({ statusCode: 404 })).toEqual([]);
  });
});
