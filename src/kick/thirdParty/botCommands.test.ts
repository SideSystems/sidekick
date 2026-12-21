import { describe, expect, it } from "vitest";
import { cleanName, describeReply, matchCommands, mergeCommands, truncate, usableCommands, type ChannelCommand } from "./botCommands";

const command = (over: Partial<ChannelCommand> & { name: string }): ChannelCommand => ({
  aliases: [],
  reply: "",
  sources: ["streamelements"],
  modOnly: false,
  cost: null,
  cooldownS: null,
  ...over,
});

describe("describeReply", () => {
  it("writes the variables of both bots as words", () => {
    expect(describeReply("$(user) has $(user.points) points")).toBe("⟨user⟩ has ⟨points⟩ points");
    expect(describeReply("hi ${touser}, ${sender} says hi")).toBe("hi ⟨target⟩, ⟨user⟩ says hi");
    expect(describeReply("Stream is up for $(channel.uptime)")).toBe("Stream is up for ⟨uptime⟩");
  });

  it("finds the end of a variable that holds brackets and quotes of its own", () => {
    expect(describeReply("$(random.pick 'Na Míčánce 32' 'U Výstavby (3)')!")).toBe("⟨random⟩!");
  });

  it("names a variable it does not know by its first word", () => {
    expect(describeReply("$(variable), https://x.cz")).toBe("⟨variable⟩, https://x.cz");
    expect(describeReply("$(customapi https://a.b/c?x=1)")).toBe("⟨customapi⟩");
  });

  it("leaves an unclosed variable and a lone dollar sign alone", () => {
    expect(describeReply("costs $5 and $(user")).toBe("costs $5 and $(user");
  });

  it("squeezes whitespace and line breaks", () => {
    expect(describeReply("a \n  b")).toBe("a b");
  });
});

describe("truncate", () => {
  it("keeps text at the limit and cuts one over", () => {
    expect(truncate("abcde", 5)).toEqual({ text: "abcde", cut: false });
    expect(truncate("abcdef", 5)).toEqual({ text: "abcde…", cut: true });
  });

  it("counts characters, not code units, and trims the space before the dots", () => {
    expect(truncate("👉👉👉👉👉👉", 5)).toEqual({ text: "👉👉👉👉👉…", cut: true });
    expect(truncate("ab cd efgh", 6)).toEqual({ text: "ab cd…", cut: true });
  });
});

describe("mergeCommands", () => {
  it("makes one entry of a name both bots have, with both sources", () => {
    const merged = mergeCommands(
      [command({ name: "dc", sources: ["botrix"], reply: "discord" })],
      [command({ name: "dc", sources: ["streamelements"], reply: "other", cooldownS: 5 })],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ name: "dc", sources: ["botrix", "streamelements"], reply: "discord", cooldownS: 5 });
  });

  it("is a moderator command only when every bot says so", () => {
    const merged = mergeCommands([command({ name: "so", modOnly: true })], [command({ name: "so", modOnly: false, sources: ["botrix"] })]);
    expect(merged[0]?.modOnly).toBe(false);
  });

  it("sorts by name and drops nameless entries", () => {
    expect(mergeCommands([command({ name: "b" }), command({ name: "" }), command({ name: "a" })]).map((c) => c.name)).toEqual(["a", "b"]);
  });
});

describe("usableCommands", () => {
  it("hides moderator commands from everyone else", () => {
    const list = [command({ name: "a" }), command({ name: "b", modOnly: true })];
    expect(usableCommands(list, false).map((c) => c.name)).toEqual(["a"]);
    expect(usableCommands(list, true).map((c) => c.name)).toEqual(["a", "b"]);
  });
});

describe("matchCommands", () => {
  const list = [command({ name: "discord" }), command({ name: "dc", aliases: ["disc"] }), command({ name: "points", aliases: ["d"] })];

  it("lists names that start with the text, shortest first, then aliases that do", () => {
    expect(matchCommands(list, "d", 8).map((c) => c.name)).toEqual(["dc", "discord", "points"]);
  });

  it("matches without the bang and ignores case, and respects the limit", () => {
    expect(matchCommands(list, "!DI", 8).map((c) => c.name)).toEqual(["discord", "dc"]);
    expect(matchCommands(list, "", 2)).toHaveLength(2);
  });
});

describe("cleanName", () => {
  it("drops the bang and lowercases", () => {
    expect(cleanName(" !!DC ")).toBe("dc");
  });
});
