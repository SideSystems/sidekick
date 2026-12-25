import { describe, expect, it } from "vitest";
import {
  addressesUser,
  buildCatalog,
  encodeKickEmotes,
  mentions,
  renderMessage,
  searchEmotes,
  tokenizeText,
  withEmotes,
  type Emote,
  type EmoteSet,
} from "./emotes";

function emote(name: string, source: Emote["source"], extra: Partial<Emote> = {}): Emote {
  return { name, url: `https://cdn/${source}/${name}`, previewUrl: "", source, zeroWidth: false, kickId: null, locked: false, ...extra };
}

const set = (source: Emote["source"], emotes: Emote[]): EmoteSet => ({ id: source, label: source, source, iconUrl: null, emotes });

describe("buildCatalog", () => {
  const catalog = buildCatalog([
    set("kick", [emote("pixelfoxBass", "kick", { kickId: 1 }), emote("pixelfoxSub", "kick", { kickId: 2, locked: true })]),
    set("7tv-global", [emote("KEKW", "7tv-global"), emote("Clap", "7tv-global")]),
    set("7tv-channel", [emote("KEKW", "7tv-channel")]),
  ]);

  it("lets channel emotes shadow global ones and keeps locked Kick emotes out", () => {
    expect(catalog.words.get("KEKW")?.source).toBe("7tv-channel");
    expect(catalog.kick.has("pixelfoxBass")).toBe(true);
    expect(catalog.kick.has("pixelfoxSub")).toBe(false);
    expect(catalog.usable.map((e) => e.name)).toEqual(["pixelfoxBass", "KEKW", "Clap"]);
  });

  it("renders a Kick emote typed as plain text, but never a locked one, and 7TV wins a shared name", () => {
    expect(catalog.words.get("pixelfoxBass")?.source).toBe("kick");
    expect(catalog.words.has("pixelfoxSub")).toBe(false);
    const shared = buildCatalog([set("kick", [emote("EZ", "kick", { kickId: 3 })]), set("7tv-global", [emote("EZ", "7tv-global")])]);
    expect(shared.words.get("EZ")?.source).toBe("7tv-global");
  });

  it("encodes typed Kick emote names as tokens", () => {
    expect(encodeKickEmotes("hi pixelfoxBass KEKW pixelfoxSub", catalog.kick)).toBe("hi [emote:1:pixelfoxBass] KEKW pixelfoxSub");
  });
});

describe("tokenizeText", () => {
  const words = new Map<string, Emote>([
    ["KEKW", emote("KEKW", "7tv-channel")],
    ["RainTime", emote("RainTime", "7tv-global", { zeroWidth: true })],
  ]);

  it("replaces whole words only", () => {
    expect(tokenizeText("lol KEKW KEKWait", words)).toEqual([
      { type: "text", text: "lol " },
      { type: "emote", emotes: [words.get("KEKW")] },
      { type: "text", text: " KEKWait" },
    ]);
  });

  it("stacks zero-width emotes on the emote before them", () => {
    expect(tokenizeText("KEKW RainTime ok", words)).toEqual([
      { type: "emote", emotes: [words.get("KEKW"), words.get("RainTime")] },
      { type: "text", text: " ok" },
    ]);
    // Nothing to stack onto: shown on its own.
    expect(tokenizeText("RainTime", words)).toEqual([{ type: "emote", emotes: [words.get("RainTime")] }]);
  });
});

describe("renderMessage", () => {
  it("stacks a zero-width 7TV emote on a Kick emote token", () => {
    const words = new Map([["RainTime", emote("RainTime", "7tv-global", { zeroWidth: true })]]);
    const parts = renderMessage(
      [
        { type: "emote", name: "pixelfoxBass", url: "https://files.kick.com/emotes/1/fullsize" },
        { type: "text", text: " RainTime" },
      ],
      words,
    );
    expect(parts).toHaveLength(1);
    expect(parts[0]?.type === "emote" && parts[0].emotes.map((e) => e.name)).toEqual(["pixelfoxBass", "RainTime"]);
  });
});

describe("mentions", () => {
  it("matches @name or the bare name as a word", () => {
    const text = (t: string) => [{ type: "text" as const, text: t }];
    expect(mentions(text("hi @NightOwl!"), "nightowl")).toBe(true);
    expect(mentions(text("nightowl gg"), "NightOwl")).toBe(true);
    expect(mentions(text("nightowlfan"), "NightOwl")).toBe(false);
  });
});

describe("addressesUser", () => {
  const parts = [{ type: "text" as const, text: "to ještě běží jo xdd" }];
  it("counts a reply to the user, whatever the case", () => {
    expect(addressesUser({ parts, replyTo: { username: "NightOwl" } }, "nightowl")).toBe(true);
  });
  it("still counts a plain mention, and ignores replies to others", () => {
    expect(addressesUser({ parts: [{ type: "text", text: "hi @nightowl" }], replyTo: null }, "NightOwl")).toBe(true);
    expect(addressesUser({ parts, replyTo: { username: "someone" } }, "NightOwl")).toBe(false);
  });
});

describe("searchEmotes", () => {
  it("ranks prefix matches and shorter names first", () => {
    const list = ["catJAM", "JAM", "PepeJam", "jamming"].map((n) => emote(n, "7tv-global"));
    expect(searchEmotes(list, "JAM").map((e) => e.name)).toEqual(["JAM", "jamming", "catJAM", "PepeJam"]);
    expect(searchEmotes(list, "JAM", Infinity, true).map((e) => e.name)).toEqual(["JAM", "jamming"]);
  });
});

describe("renderMessage with Kick tokens", () => {
  const token = { type: "emote" as const, name: "CheergiTest", url: "https://files.kick.com/emotes/1/fullsize" };

  it("shows the same name typed as plain text as that emote, in the same message and in later ones", () => {
    const out = renderMessage([{ type: "text", text: "hi " }, token, { type: "text", text: " https://a.b/c CheergiTest" }], new Map());
    expect(out.map((p) => (p.type === "text" ? p.text : `emote:${p.emotes[0]?.name}`))).toEqual([
      "hi ",
      "emote:CheergiTest",
      " https://a.b/c ",
      "emote:CheergiTest",
    ]);
    const later = renderMessage([{ type: "text", text: "CheergiTest!" }], new Map());
    expect(later.map((p) => p.type)).toEqual(["text"]);
    const again = renderMessage([{ type: "text", text: "x CheergiTest" }], new Map());
    expect(again.map((p) => p.type)).toEqual(["text", "emote"]);
  });

  it("keeps a collectible's name as text when typed without the token (its sender may not own it)", () => {
    const owned = { type: "emote" as const, name: "collectiblesErm", url: "https://files.kick.com/emotes/5748062/fullsize" };
    renderMessage([owned], new Map());
    const out = renderMessage([{ type: "text", text: "gg collectiblesErm" }], new Map());
    expect(out.map((p) => p.type)).toEqual(["text"]);
  });

  it("labels a Twitch emote as Twitch and does not carry it over to text in other chats", () => {
    const smiley = { type: "emote" as const, name: ":D", url: "https://static-cdn.jtvnw.net/emoticons/v2/3/default/dark/1.0" };
    const twitch = renderMessage([smiley], new Map());
    expect(twitch[0]?.type === "emote" && twitch[0].emotes[0]?.source).toBe("twitch");
    expect(renderMessage([{ type: "text", text: "gg :D" }], new Map())).toEqual([{ type: "text", text: "gg :D" }]);
  });

  it("keeps a Kick emote's name as text in a Twitch chat, also with a chatter's personal emotes on top", () => {
    renderMessage([token], new Map());
    const { words } = buildCatalog([], "twitch");
    const text = [{ type: "text" as const, text: "gg CheergiTest" }];
    expect(renderMessage(text, words)).toEqual([{ type: "text", text: "gg CheergiTest" }]);
    const personal = withEmotes(words, [emote("Mine", "7tv-personal")]);
    expect(renderMessage(text, personal)).toEqual([{ type: "text", text: "gg CheergiTest" }]);
    expect(renderMessage([{ type: "text", text: "Mine" }], personal).map((p) => p.type)).toEqual(["emote"]);
  });
});

describe("invisible characters in front of a word", () => {
  it("do not keep a word from being an emote (7TV's anti-duplicate character)", () => {
    const words = new Map<string, Emote>([["Cheergi", emote("Cheergi", "7tv-channel")]]);
    const out = tokenizeText("x https://www.instagram.com/rivercat2k/ \u{E0021}Cheergi", words);
    expect(out.map((p) => p.type)).toEqual(["text", "emote"]);
    expect(tokenizeText("\u200BCheergi", words).map((p) => p.type)).toEqual(["emote"]);
  });
});
