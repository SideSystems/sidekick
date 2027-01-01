import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isMedalClipId, medalClipIdFromUrl, medalClipUrl, parseMedalClip } from "./media";

const ID = "2WRj40tpY_EU9";

describe("medal clip links", () => {
  it.each([
    `https://medal.tv/games/valorant/clips/${ID}`,
    `https://www.medal.tv/games/valorant/clips/${ID}?invite=cr-abc`,
    `https://medal.tv/games/valorant/clip/${ID}`,
    `https://medal.tv/cs/games/valorant/clips/${ID}`,
    `https://medal.tv/pt-br/clips/${ID}`,
    `https://medal.tv/clips/${ID}/d1337abc`,
  ])("reads %s", (link) => {
    expect(medalClipIdFromUrl(link)).toBe(`medal:${ID}`);
  });

  it.each([
    "https://medal.tv/games/valorant",
    "https://medal.tv/games/valorant/clips",
    "https://medal.tv/users/19335460",
    `http://medal.tv/clips/${ID}`,
    `https://notmedal.tv/clips/${ID}`,
    `https://medal.tv.evil.com/clips/${ID}`,
    "https://medal.tv/clips/a%2Fb12345",
    "not a link",
  ])("ignores %s", (link) => {
    expect(medalClipIdFromUrl(link)).toBeNull();
  });

  it("keeps ids and links in step", () => {
    expect(isMedalClipId(`medal:${ID}`)).toBe(true);
    expect(isMedalClipId(ID)).toBe(false);
    expect(isMedalClipId("medal:a/b12345")).toBe(false);
    expect(medalClipUrl(`medal:${ID}`)).toBe(`https://medal.tv/clips/${ID}`);
  });
});

describe("parseMedalClip", () => {
  const video = "https://cdn.medal.tv/source/1/a.mp4?auth=x";

  it("names who posted it, and no channel: a Medal name is no Kick channel", () => {
    const clip = parseMedalClip({
      video,
      content: {
        contentId: ID,
        contentTitle: "1v5 clutch",
        thumbnail360p: "https://cdn.medal.tv/a.jpg",
        videoLengthSeconds: 25,
        views: 27,
        created: 1612896680000,
        poster: { displayName: "nightowl", thumbnail: "https://cdn.medal.tv/face.png" },
        category: { categoryName: "Valorant" },
      },
    });
    expect(clip).toEqual({
      id: `medal:${ID}`,
      title: "1v5 clutch",
      thumbnailUrl: "https://cdn.medal.tv/a.jpg",
      durationSeconds: 25,
      views: 27,
      createdAt: 1612896680000,
      creator: "nightowl",
      creatorAvatarUrl: "https://cdn.medal.tv/face.png",
      category: "Valorant",
      sourceUrl: video,
    });
  });

  it("gets by with little, and gives null for no clip", () => {
    expect(parseMedalClip({ video, content: { contentId: ID } })).toMatchObject({ title: "Medal", creator: null, sourceUrl: video });
    expect(parseMedalClip(null)).toBeNull();
  });
});

it.each(["csp", "devCsp"] as const)("%s lets Medal's videos and pictures load", (policy) => {
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
    app: { security: Record<"csp" | "devCsp", Record<string, string>> };
  };
  for (const kind of ["media-src", "img-src"]) expect(conf.app.security[policy][kind]?.split(" ")).toContain("https://cdn.medal.tv");
});
