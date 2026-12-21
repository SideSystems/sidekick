import { describe, expect, it } from "vitest";
import { parseBadges, parseBttv, parseFfz, twitchEmote, wordsForMessage } from "./emotes";

describe("Twitch chat extras", () => {
  it("reads BTTV channel, shared and global emotes", () => {
    const channel = { channelEmotes: [{ id: "a1", code: "catJAM" }], sharedEmotes: [{ id: "b2", code: "pepeD" }] };
    expect(parseBttv(channel).map((e) => [e.name, e.url, e.source])).toEqual([
      ["catJAM", "https://cdn.betterttv.net/emote/a1/1x", "bttv"],
      ["pepeD", "https://cdn.betterttv.net/emote/b2/1x", "bttv"],
    ]);
    expect(parseBttv([{ id: "g", code: ":tf:" }]).map((e) => e.name)).toEqual([":tf:"]);
    expect(parseBttv({ message: "user not found" })).toEqual([]);
  });

  it("reads FFZ emotes from BTTV's cache", () => {
    const raw = [{ id: 246878, code: "WideHard", images: { "1x": "https://cdn.betterttv.net/frankerfacez_emote/246878/1", "2x": null } }];
    expect(parseFfz(raw).map((e) => [e.name, e.url, e.source])).toEqual([
      ["WideHard", "https://cdn.betterttv.net/frankerfacez_emote/246878/1", "ffz"],
    ]);
  });

  it("reads global and channel badges, the channel's winning", () => {
    const raw = {
      data: {
        badges: [{ setID: "subscriber", version: "0", imageURL: "https://g/sub", title: "Subscriber" }],
        user: { broadcastBadges: [{ setID: "subscriber", version: "0", imageURL: "https://c/sub", title: "Sub" }] },
      },
    };
    expect(parseBadges(raw).get("subscriber/0")).toEqual({ url: "https://c/sub", title: "Sub" });
  });

  it("puts a message's Twitch emotes over the channel's words", () => {
    const words = new Map([["Kappa", { ...twitchEmote("1", "Kappa"), source: "bttv" as const }]]);
    const lookup = wordsForMessage(words, [{ id: "25", name: "Kappa" }]);
    expect(lookup.get("Kappa")?.url).toBe("https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0");
    expect(lookup.size).toBe(1);
  });
});
