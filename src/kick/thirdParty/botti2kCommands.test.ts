import { describe, expect, it } from "vitest";
import { parseBotti2kCommands } from "./botti2kCommands";

// Rows as botti2K answered for the channel rivercat on 2026-10-27.
describe("parseBotti2kCommands", () => {
  it("reads the first trigger as the name, the rest as aliases, and the description, else the response", () => {
    const list = parseBotti2kCommands({
      channel: { name: "rivercat", slug: "rivercat", live: true },
      commands: [
        { triggers: ["!cats", "!kocicky"], type: "simple", response: ":3 catPls", description: null },
        { triggers: ["!ai"], type: "script", description: "!ai <otázka> – odpověď od Gemini" },
        { triggers: ["!iq"], type: "simple", response: "{user} má {random.int 1-200}IQ", description: "Zjisti, jak na tom dneska jsi" },
        { triggers: ["!pin"], type: "simple", response: "x", mod: true },
      ],
    });
    expect(list).toEqual([
      { name: "cats", aliases: ["kocicky"], reply: ":3 catPls", sources: ["botti2k"], modOnly: false, cost: null, cooldownS: null },
      {
        name: "ai",
        aliases: [],
        reply: "!ai <otázka> – odpověď od Gemini",
        sources: ["botti2k"],
        modOnly: false,
        cost: null,
        cooldownS: null,
      },
      {
        name: "iq",
        aliases: [],
        reply: "Zjisti, jak na tom dneska jsi",
        sources: ["botti2k"],
        modOnly: false,
        cost: null,
        cooldownS: null,
      },
      { name: "pin", aliases: [], reply: "x", sources: ["botti2k"], modOnly: true, cost: null, cooldownS: null },
    ]);
  });

  it("leaves out triggers without a bang, which are no commands", () => {
    const list = parseBotti2kCommands({
      commands: [{ triggers: ["CLEAN"] }, { triggers: ["o7", "!dc"] }, { triggers: ["!a b"] }],
    });
    expect(list.map((c) => c.name)).toEqual(["dc"]);
  });

  it("skips rows that do not fit, and has nothing for an answer that is no list", () => {
    const rows = [{ response: "no triggers" }, { triggers: [] }, { triggers: [5] }, { triggers: ["!ok"] }];
    expect(parseBotti2kCommands({ commands: rows }).map((c) => c.name)).toEqual(["ok"]);
    expect(parseBotti2kCommands(null)).toEqual([]);
    expect(parseBotti2kCommands({ error: "x" })).toEqual([]);
    expect(parseBotti2kCommands([])).toEqual([]);
  });
});
