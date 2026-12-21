import { describe, expect, it } from "vitest";
import { defaultName, linkForSource, savableKind } from "./savable";

describe("savableKind", () => {
  it("saves links to stable hosts as they are", () => {
    expect(savableKind("https://i.imgur.com/a.png")).toBe("direct");
    expect(savableKind("https://ctrlv.cz/PL22")).toBe("direct");
    expect(savableKind("https://tenor.com/view/hello-hi-wave-gif-27184381")).toBe("direct");
    expect(savableKind("https://giphy.com/gifs/funny-cat-3o7TKSjRrfIPjeiVyM")).toBe("direct");
    expect(savableKind("https://media.tenor.com/x/y.gif")).toBe("direct");
  });

  it("re-uploads Discord attachment images, and never offers Discord GIFs", () => {
    expect(savableKind("https://cdn.discordapp.com/attachments/1/2/cat.png?ex=1&is=2&hm=3")).toBe("discord-image");
    expect(savableKind("https://media.discordapp.net/attachments/1/2/cat.webp")).toBe("discord-image");
    expect(savableKind("https://cdn.discordapp.com/attachments/1/2/cat.gif?ex=1")).toBeNull();
    expect(savableKind("https://cdn.discordapp.com/attachments/1/2/cat.GIF")).toBeNull();
  });

  it("ignores everything else", () => {
    expect(savableKind("https://evil.example/cat.png")).toBeNull();
    expect(savableKind("not a url")).toBeNull();
  });
});

describe("linkForSource", () => {
  it("turns the chat's image sources back into the links people posted", () => {
    expect(linkForSource("ctrlv:PL22")).toBe("https://ctrlv.cz/PL22");
    expect(linkForSource("tenor:hello-gif-27184381")).toBe("https://tenor.com/view/hello-gif-27184381");
    expect(linkForSource("https://i.imgur.com/a.png")).toBe("https://i.imgur.com/a.png");
  });
});

describe("defaultName", () => {
  it("names a picture after its file, slug or code", () => {
    expect(defaultName("https://i.imgur.com/cat.png?x=1")).toBe("cat");
    expect(defaultName("https://tenor.com/view/hello-hi-wave-gif-27184381")).toBe("hello hi wave");
    expect(defaultName("https://ctrlv.cz/PL22")).toBe("PL22");
    expect(defaultName("https://giphy.com/gifs/funny-cat-3o7TKSjRrfIPjeiVyM")).toBe("funny cat");
  });

  it("falls back to the host", () => {
    expect(defaultName("https://i.imgur.com/")).toBe("i.imgur.com");
  });
});
