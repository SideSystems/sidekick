import { describe, expect, it } from "vitest";
import { ctrlvCode, gridPreview, imageUrlFor, isCtrlvPicture, kappalolId, shortLink, tenorSlug } from "./imageLinks";

describe("imageUrlFor", () => {
  it("embeds direct images from known hosts", () => {
    expect(imageUrlFor("https://i.imgur.com/DrSYc6d.jpeg")).toBe("https://i.imgur.com/DrSYc6d.jpeg");
    expect(imageUrlFor("https://ctrlv.cz/shots/2026/10/06/abcd.png")).toBe("https://ctrlv.cz/shots/2026/10/06/abcd.png");
    expect(imageUrlFor("https://media.tenor.com/x/y.gif")).toBe("https://media.tenor.com/x/y.gif");
  });

  it("turns imgur page links into the image, but not albums", () => {
    expect(imageUrlFor("https://imgur.com/DrSYc6d")).toBe("https://i.imgur.com/DrSYc6d.jpg");
    expect(imageUrlFor("https://imgur.com/a/DrSYc6d")).toBeNull();
    expect(imageUrlFor("https://imgur.com/gallery/DrSYc6d")).toBeNull();
  });

  it("ignores other hosts, non-images and non-https", () => {
    expect(imageUrlFor("https://evil.example/cat.png")).toBeNull();
    expect(imageUrlFor("https://i.imgur.com/")).toBeNull();
    expect(imageUrlFor("http://i.imgur.com/x.png")).toBeNull();
    expect(imageUrlFor("https://user:pw@i.imgur.com/x.png")).toBeNull();
    expect(imageUrlFor("not a url")).toBeNull();
  });
});

describe("gif links", () => {
  it("embeds Discord attachments with their signed query", () => {
    const link = "https://cdn.discordapp.com/attachments/1/2/cat.gif?ex=1&is=2&hm=3";
    expect(imageUrlFor(link)).toBe(link);
  });

  it("embeds numbered Tenor and Giphy hosts", () => {
    expect(imageUrlFor("https://media1.tenor.com/m/7GtPTxJ5VCIAAAAC/x.gif")).not.toBeNull();
    expect(imageUrlFor("https://media3.giphy.com/media/abc/giphy.gif")).not.toBeNull();
    expect(imageUrlFor("https://media.evil.com/x.gif")).toBeNull();
  });

  it("turns Giphy page links into the gif", () => {
    const gif = "https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif";
    expect(imageUrlFor("https://giphy.com/gifs/funny-cat-3o7TKSjRrfIPjeiVyM")).toBe(gif);
    expect(imageUrlFor("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM")).toBe(gif);
    expect(imageUrlFor("https://giphy.com/embed/3o7TKSjRrfIPjeiVyM")).toBe(gif);
    expect(imageUrlFor("https://giphy.com/search/cats")).toBeNull();
  });

  it("reads the slug of Tenor page links", () => {
    expect(tenorSlug("https://tenor.com/view/hello-hi-wave-gif-27184381")).toBe("hello-hi-wave-gif-27184381");
    expect(tenorSlug("https://tenor.com/cs/view/hello-gif-27184381")).toBe("hello-gif-27184381");
    expect(tenorSlug("https://tenor.com/search/hello-gifs")).toBeNull();
    expect(tenorSlug("https://evil.example/view/hello-gif-27184381")).toBeNull();
  });
});

describe("ctrlvCode", () => {
  it("reads share codes, not other paths", () => {
    expect(ctrlvCode("https://ctrlv.cz/PL22")).toBe("PL22");
    expect(ctrlvCode("https://ctrlv.link/PL22/")).toBe("PL22");
    expect(ctrlvCode("https://ctrlv.sk/8KKZ")).toBe("8KKZ");
    expect(ctrlvCode("https://ctrlv.cz/shots/2026/10/06/PL22.png")).toBeNull();
    expect(ctrlvCode("https://evil.example/PL22")).toBeNull();
  });
});

describe("kappalolId", () => {
  it("reads kappalol media ids while skipping reserved pages", () => {
    expect(kappalolId("https://kappalol.com/aB39_x")).toBe("aB39_x");
    expect(kappalolId("https://www.kappalol.com/xyz123/")).toBe("xyz123");
    expect(kappalolId("https://kappalol.com/uploaders")).toBeNull();
    expect(kappalolId("https://kappalol.com/api/upload")).toBeNull();
    expect(kappalolId("http://kappalol.com/aB39_x")).toBeNull();
    expect(kappalolId("https://evil.example/aB39_x")).toBeNull();
  });
});

describe("gridPreview", () => {
  it("takes the small version of Giphy and Tenor GIFs", () => {
    expect(gridPreview("https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif")).toBe(
      "https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.webp",
    );
    expect(gridPreview("https://media1.tenor.com/m/7GtPTxJ5VCIAAAAC/robert-pattinson.gif")).toBe(
      "https://media1.tenor.com/m/7GtPTxJ5VCIAAAAM/robert-pattinson.gif",
    );
  });

  it("leaves other images alone", () => {
    for (const url of [
      "https://i.imgur.com/DrSYc6d.jpeg",
      "https://i.giphy.com/3o7TKSjRrfIPjeiVyM.gif",
      "https://media.tenor.com/x/y.gif",
      "hello",
    ])
      expect(gridPreview(url)).toBe(url);
  });
});

describe("shortLink", () => {
  it("shortens Giphy and Tenor links to the same GIF", () => {
    expect(shortLink("https://giphy.com/gifs/funny-cat-reaction-3o7TKSjRrfIPjeiVyM")).toBe("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM");
    expect(shortLink("https://media2.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif")).toBe("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM");
    expect(
      shortLink(
        "https://media2.giphy.com/media/v1.Y2lkPTc5MGI3NjExeWpxMmQ5cXJ1b3JqOWFncG95cTNzeXQxa3JldjR3YzE1NHdqNGhlcSZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/XPoKNvkweSo4WdZA50/giphy.gif",
      ),
    ).toBe("https://giphy.com/gifs/XPoKNvkweSo4WdZA50");
    expect(shortLink("https://tenor.com/view/robert-pattinson-bruce-wayne-the-gif-27184381")).toBe("https://tenor.com/view/gif-27184381");
  });

  it("leaves links that are not shorter, or not GIF pages, alone", () => {
    expect(shortLink("https://tenor.com/view/gif-27184381")).toBe("https://tenor.com/view/gif-27184381");
    expect(shortLink("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM")).toBe("https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM");
    expect(shortLink("https://example.com/a/very/long/path")).toBe("https://example.com/a/very/long/path");
    expect(shortLink("hello")).toBe("hello");
  });
});

describe("isCtrlvPicture", () => {
  it("knows share pages and pictures of ctrlv only", () => {
    expect(isCtrlvPicture("https://ctrlv.cz/PL22")).toBe(true);
    expect(isCtrlvPicture("https://ctrlv.sk/PL22")).toBe(true);
    expect(isCtrlvPicture("https://ctrlv.cz/shots/2026/10/06/PL22.png")).toBe(true);
    expect(isCtrlvPicture("https://ctrlv.cz/images/logo.png")).toBe(false);
    expect(isCtrlvPicture("https://kappalol.com/PL22")).toBe(false);
    expect(isCtrlvPicture("https://ctrlv.cz.evil.example/PL22")).toBe(false);
  });
});
