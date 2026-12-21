import { describe, expect, it } from "vitest";
import { shortenLinks, stillInMessage, swapLink, type PendingSave } from "./pendingSave";

const pending: PendingSave = { link: "https://i.imgur.com/a.png", name: "Cat", kind: "direct" };

describe("stillInMessage", () => {
  it("is true while the link is a word of the text", () => {
    expect(stillInMessage(pending, "look https://i.imgur.com/a.png now")).toBe(true);
    expect(stillInMessage(pending, "https://i.imgur.com/a.png")).toBe(true);
  });

  it("is false once the link was edited out or only a longer link remains", () => {
    expect(stillInMessage(pending, "look at this")).toBe(false);
    expect(stillInMessage(pending, "https://i.imgur.com/a.png2")).toBe(false);
    expect(stillInMessage(null, "https://i.imgur.com/a.png")).toBe(false);
  });
});

describe("swapLink", () => {
  it("replaces the link and leaves the rest of the text", () => {
    expect(swapLink("look https://i.imgur.com/a.png now", pending.link, "https://ctrlv.cz/PL22")).toBe("look https://ctrlv.cz/PL22 now");
  });

  it("does not touch a longer link that starts the same way", () => {
    expect(swapLink("https://i.imgur.com/a.png2 https://i.imgur.com/a.png", pending.link, "X")).toBe("https://i.imgur.com/a.png2 X");
  });
});

describe("shortenLinks", () => {
  it("shortens only the links of a message", () => {
    expect(shortenLinks("look https://tenor.com/view/some-long-name-gif-27184381 lol")).toBe(
      "look https://tenor.com/view/gif-27184381 lol",
    );
  });
});
