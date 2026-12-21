import { describe, expect, it } from "vitest";
import {
  isTwitchClipId,
  parseTwitchClip,
  parseTwitchClipList,
  parseTwitchVideos,
  twitchClipIdFromUrl,
  twitchClipUrl,
  twitchVideoIdFromUrl,
} from "./media";

const SLUG = "TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ";
const node = {
  slug: SLUG,
  title: "F Shroud",
  viewCount: 564000,
  createdAt: "2023-06-02T11:41:50Z",
  durationSeconds: 28,
  thumbnailURL: "https://static-cdn.jtvnw.net/thumb.jpg",
  curator: { login: "pato_bolado", displayName: "Pato_Bolado" },
  game: { name: "Diablo IV" },
  videoOffsetSeconds: 48930,
  video: { id: "1835200464" },
};

describe("twitch clip links", () => {
  it("reads both clip link forms", () => {
    expect(twitchClipIdFromUrl(`https://clips.twitch.tv/${SLUG}`)).toBe(`twitch:${SLUG}`);
    expect(twitchClipIdFromUrl(`https://www.twitch.tv/shroud/clip/${SLUG}?filter=clips`)).toBe(`twitch:${SLUG}`);
    expect(twitchClipIdFromUrl(`https://m.twitch.tv/shroud/clip/${SLUG}`)).toBe(`twitch:${SLUG}`);
  });

  it("ignores other links", () => {
    expect(twitchClipIdFromUrl("https://www.twitch.tv/shroud")).toBeNull();
    expect(twitchClipIdFromUrl("https://www.twitch.tv/shroud/clips")).toBeNull();
    expect(twitchClipIdFromUrl(`http://clips.twitch.tv/${SLUG}`)).toBeNull();
    expect(twitchClipIdFromUrl("https://clips.twitch.tv/a/b")).toBeNull();
    expect(twitchClipIdFromUrl(`https://evil.com/shroud/clip/${SLUG}`)).toBeNull();
  });

  it("keeps ids and links in step", () => {
    expect(isTwitchClipId(`twitch:${SLUG}`)).toBe(true);
    expect(isTwitchClipId("clip_01K9ABCDEF0123456789")).toBe(false);
    expect(isTwitchClipId("twitch:a/b")).toBe(false);
    expect(twitchClipUrl(`twitch:${SLUG}`)).toBe(`https://clips.twitch.tv/${SLUG}`);
  });

  it("reads video links", () => {
    expect(twitchVideoIdFromUrl("https://www.twitch.tv/videos/2955846074")).toBe(2955846074);
    expect(twitchVideoIdFromUrl("https://www.twitch.tv/videos/abc")).toBeNull();
    expect(twitchVideoIdFromUrl("https://www.twitch.tv/shroud")).toBeNull();
  });
});

describe("twitch clip answers", () => {
  it("plays the best quality with its token", () => {
    const clip = parseTwitchClip({
      data: {
        clip: {
          ...node,
          broadcaster: { login: "shroud", displayName: "shroud" },
          playbackAccessToken: { signature: "sig1", value: '{"a":1}' },
          videoQualities: [
            { quality: "720", sourceURL: "https://cdn.example/720/index.mp4" },
            { quality: "1080", sourceURL: "https://cdn.example/1080/index.mp4" },
          ],
        },
      },
    });
    expect(clip).toMatchObject({
      id: `twitch:${SLUG}`,
      channelKey: "twitch:shroud",
      creator: "Pato_Bolado",
      livestreamId: "1835200464",
      vodOffset: 48930,
    });
    const src = new URL(clip!.sourceUrl);
    expect(src.pathname).toBe("/1080/index.mp4");
    expect(src.searchParams.get("sig")).toBe("sig1");
    expect(src.searchParams.get("token")).toBe('{"a":1}');
  });

  it("is null for a missing clip", () => {
    expect(parseTwitchClip({ data: { clip: null } })).toBeNull();
  });

  it("lists clips without sources, and tells a refusal from an empty list", () => {
    const clips = parseTwitchClipList({
      data: {
        user: { login: "shroud", displayName: "shroud", clips: { edges: [{ node }, { node: { ...node, slug: "OtherClip-abc" } }] } },
      },
    });
    expect(clips?.map((c) => c.id)).toEqual([`twitch:${SLUG}`, "twitch:OtherClip-abc"]);
    expect(clips?.[0]!.sourceUrl).toBe("");
    expect(parseTwitchClipList({ data: { user: null } })).toEqual([]);
    expect(
      parseTwitchClipList({
        errors: [{ message: "failed integrity check" }],
        data: { user: { login: "a", displayName: "a", clips: null } },
      }),
    ).toBeNull();
  });

  it("hides the processing picture of an ongoing broadcast", () => {
    const [video] = parseTwitchVideos({
      data: {
        user: {
          videos: {
            edges: [
              {
                node: {
                  id: "2955846074",
                  title: "POE2",
                  lengthSeconds: 18239,
                  previewThumbnailURL: "https://vod-secure.twitch.tv/_404/404_processing_320x180.png",
                  createdAt: "2026-12-11T18:58:07Z",
                  viewCount: 343,
                  game: null,
                },
              },
            ],
          },
        },
      },
    });
    expect(video).toMatchObject({ id: 2955846074, thumbnailUrl: null, durationSeconds: 18239 });
  });
});
