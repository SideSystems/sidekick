import { describe, expect, it } from "vitest";
import type { Emote } from "@/kick/emotes";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import type { CompletionTarget } from "../composerText";
import { completionCount, completionValue, emptyCompletion, type CommandHelpEntry, type Completion } from "./completion";

const target = (kind: CompletionTarget["kind"], plain?: boolean): CompletionTarget => ({ kind, query: "", start: 0, end: 0, plain });
const completion = (kind: CompletionTarget["kind"], lists: Partial<Completion>, plain?: boolean): Completion => ({
  ...emptyCompletion(target(kind, plain)),
  ...lists,
});

describe("completionValue", () => {
  it("is what accepting writes for each kind", () => {
    expect(completionValue(completion("emote", { emotes: [{ name: "Kappa" } as Emote] }), 0)).toBe("Kappa");
    expect(completionValue(completion("command", { commands: [{ name: "ban" } as CommandHelpEntry] }), 0)).toBe("/ban");
    expect(completionValue(completion("bot", { bots: [{ name: "points" } as ChannelCommand] }), 0)).toBe("!points");
    expect(completionValue(completion("value", { values: ["1m", "10m"] }), 1)).toBe("10m");
    expect(completionValue(completion("user", { users: ["ann"] }), 0)).toBe("@ann");
  });

  it("writes a name in a command without the @", () => {
    expect(completionValue(completion("user", { users: ["ann"] }, true), 0)).toBe("ann");
  });

  it("is nothing past the end of the list", () => {
    for (const kind of ["emote", "command", "bot", "value", "user"] as const) {
      expect(completionValue(emptyCompletion(target(kind)), 0)).toBeUndefined();
    }
  });
});

describe("completionCount", () => {
  it("counts whichever list is filled", () => {
    expect(completionCount(emptyCompletion(target("user")))).toBe(0);
    expect(completionCount(completion("user", { users: ["ann", "bob"] }))).toBe(2);
    expect(completionCount(completion("value", { values: ["1m", "10m", "1h"] }))).toBe(3);
  });
});
