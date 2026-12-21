import { describe, expect, it, vi } from "vitest";

vi.mock("@/platforms/twitch/session", () => ({ helix: vi.fn() }));

const { bestPictures } = await import("./wrappedData");

describe("bestPictures", () => {
  it("takes each picture from the channel that holds the most of the names, not the first that has it", () => {
    const first = new Map([["caw", "other-caw"]]);
    const usual = new Map([
      ["xd", "usual-xd"],
      ["caw", "usual-caw"],
      ["dans", "usual-dans"],
    ]);
    const global = new Map([
      ["caw", "global-caw"],
      ["vibee", "global-vibee"],
    ]);
    const out = bestPictures([first, usual], global);
    expect(out.get("caw")).toBe("usual-caw");
    expect(out.get("xd")).toBe("usual-xd");
    expect(out.get("vibee")).toBe("global-vibee");
  });
});

describe("largeEmote", () => {
  it("asks each CDN for its largest picture and leaves others alone", async () => {
    const { largeEmote } = await import("./wrappedData");
    expect(largeEmote("https://cdn.7tv.app/emote/01HE3BAWE0000DR138X30ZQKE6/1x.webp")).toBe(
      "https://cdn.7tv.app/emote/01HE3BAWE0000DR138X30ZQKE6/4x.avif",
    );
    expect(largeEmote("https://cdn.betterttv.net/emote/abc123/1x")).toBe("https://cdn.betterttv.net/emote/abc123/3x");
    expect(largeEmote("https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0")).toBe(
      "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/3.0",
    );
    expect(largeEmote("https://files.kick.com/emotes/1/fullsize")).toBe("https://files.kick.com/emotes/1/fullsize");
  });
});
