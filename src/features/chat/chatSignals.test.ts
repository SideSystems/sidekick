import { describe, expect, it } from "vitest";
import type { Emote, RenderPart } from "@/kick/emotes";
import { COMBO_TIMEOUT_MS, ComboTracker, containsHighlight, singleEmote } from "./chatSignals";

const emote = (name: string): Emote => ({
  name,
  url: "",
  previewUrl: "",
  source: "7tv-global",
  zeroWidth: false,
  kickId: null,
  locked: false,
});

describe("containsHighlight", () => {
  const text = (t: string) => [{ type: "text" as const, text: t }];
  it("matches whole words, any case, including Czech letters", () => {
    expect(containsHighlight(text("kdo hraje Valheim?"), ["valheim"])).toBe(true);
    expect(containsHighlight(text("Šílený den"), ["šílený"])).toBe(true);
    expect(containsHighlight(text("valheimer"), ["valheim"])).toBe(false);
    expect(containsHighlight(text("anything"), [])).toBe(false);
  });
});

describe("singleEmote", () => {
  const kekw = emote("KEKW");
  it("accepts one emote, also repeated, and nothing else", () => {
    const one: RenderPart[] = [{ type: "emote", emotes: [kekw] }];
    const repeated: RenderPart[] = [
      { type: "emote", emotes: [kekw] },
      { type: "text", text: " " },
      { type: "emote", emotes: [kekw] },
    ];
    const mixed: RenderPart[] = [
      { type: "emote", emotes: [kekw] },
      { type: "text", text: " lol" },
    ];
    expect(singleEmote(one)).toBe(kekw);
    expect(singleEmote(repeated)).toBe(kekw);
    expect(singleEmote(mixed)).toBeNull();
  });
});

describe("ComboTracker", () => {
  it("counts distinct senders of the same emote and resets on silence", () => {
    const tracker = new ComboTracker();
    const kekw = emote("KEKW");
    tracker.push(kekw, 1, 0);
    tracker.push(kekw, 1, 100); // same person again: not counted
    tracker.push(null, 2, 200); // other chatter in between: doesn't break it
    expect(tracker.push(kekw, 3, 300)).toEqual({ emote: kekw, count: 2 });
    expect(tracker.push(emote("Pog"), 4, 400)).toEqual({ emote: emote("Pog"), count: 1 });
    tracker.expire(400 + COMBO_TIMEOUT_MS + 1);
    expect(tracker.current()).toBeNull();
  });
});
