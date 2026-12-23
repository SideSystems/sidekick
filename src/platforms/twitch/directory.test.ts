import { describe, expect, it } from "vitest";
import {
  isTwitchCategory,
  parseHelixStreams,
  parseTwitchGame,
  parseTwitchGames,
  parseTwitchGameStreams,
  parseTwitchSearch,
  parseTwitchStreams,
} from "./directory";

const broadcaster = { id: "549641692", login: "andullie", displayName: "andullie", profileImageURL: "https://a" };
const node = { title: "WoWko", viewersCount: 256, createdAt: "2026-11-29T14:09:16Z", previewImageURL: "https://p", broadcaster };

describe("Twitch directory", () => {
  it("maps Twitch's categories to the app's, under twitch:<slug>", () => {
    const raw = {
      data: {
        games: {
          edges: [
            {
              node: {
                id: "509658",
                name: "Just Chatting",
                displayName: "Just Chatting",
                slug: "just-chatting",
                viewersCount: 302545,
                boxArtURL: "https://b",
                tags: [{ localizedName: "IRL" }],
              },
            },
          ],
        },
      },
    };
    expect(parseTwitchGames(raw)).toEqual([
      {
        id: 509658,
        slug: "twitch:just-chatting",
        name: "Just Chatting",
        viewers: 302545,
        bannerUrl: "https://b",
        tags: ["IRL"],
        parent: null,
        mature: false,
      },
    ]);
    expect(isTwitchCategory("twitch:just-chatting")).toBe(true);
    expect(isTwitchCategory("just-chatting")).toBe(false);
  });

  it("maps streams to live Twitch streams; a category's streams carry that category, and one without a broadcaster is left out", () => {
    const all = {
      data: {
        streams: {
          edges: [
            { node: { ...node, game: { id: "1", name: "Frostpunk 2", slug: "frostpunk-2" } } },
            { node: { ...node, broadcaster: null } },
          ],
        },
      },
    };
    expect(parseTwitchStreams(all)).toEqual([
      {
        platform: "twitch",
        slug: "andullie",
        userId: 549641692,
        username: "andullie",
        avatarUrl: "https://a",
        title: "WoWko",
        viewers: 256,
        startedAt: "2026-11-29T14:09:16Z",
        thumbnailUrl: "https://p",
        category: { id: 1, name: "Frostpunk 2", slug: "twitch:frostpunk-2" },
        mature: false,
      },
    ]);
    const inGame = { data: { game: { id: "509658", name: "Just Chatting", slug: "just-chatting", streams: { edges: [{ node }] } } } };
    expect(parseTwitchGameStreams(inGame)[0]?.category).toEqual({ id: 509658, name: "Just Chatting", slug: "twitch:just-chatting" });
    expect(parseTwitchGameStreams({ data: { game: null } })).toEqual([]);
  });

  it("reads one category, null when Twitch has none", () => {
    const raw = {
      data: {
        game: {
          id: "1867279146",
          name: "Grand Theft Auto VI",
          slug: "grand-theft-auto-vi",
          viewersCount: 5,
          followersCount: 426256,
          description: null,
          boxArtURL: null,
          tags: [],
        },
      },
    };
    expect(parseTwitchGame(raw)).toMatchObject({
      slug: "twitch:grand-theft-auto-vi",
      followers: 426256,
      followed: false,
      description: null,
    });
    expect(parseTwitchGame({ data: { game: null } })).toBeNull();
  });

  it("reads search results: offline channels have no viewer count", () => {
    const raw = {
      data: {
        searchUsers: {
          edges: [
            {
              node: {
                login: "ohnepixel",
                displayName: "ohnePixel",
                profileImageURL: "https://a",
                stream: { viewersCount: 29667, title: "Majors", previewImageURL: "https://p" },
              },
            },
            { node: { login: "ohnepix", displayName: "ohnepix", profileImageURL: null, stream: null } },
          ],
        },
        searchCategories: { edges: [{ node: { slug: "grand-theft-auto-vi", name: "Grand Theft Auto VI", boxArtURL: "https://c" } }] },
      },
    };
    expect(parseTwitchSearch(raw)).toEqual({
      channels: [
        { login: "ohnepixel", name: "ohnePixel", avatarUrl: "https://a", viewers: 29667, title: "Majors", thumbnailUrl: "https://p" },
        { login: "ohnepix", name: "ohnepix", avatarUrl: null, viewers: null, title: null, thumbnailUrl: null },
      ],
      categories: [{ slug: "twitch:grand-theft-auto-vi", name: "Grand Theft Auto VI", thumbnailUrl: "https://c" }],
    });
  });

  it("maps a Helix streams page: picture from the avatars, thumbnail sized, cursor only while the page has streams", () => {
    const stream = {
      user_id: "549641692",
      user_login: "andullie",
      user_name: "andullie",
      game_id: "509658",
      game_name: "Just Chatting",
      title: "WoWko",
      viewer_count: 282,
      started_at: "2026-11-29T14:09:16Z",
      thumbnail_url: "https://p/live_user_andullie-{width}x{height}.jpg",
      is_mature: false,
    };
    const page = parseHelixStreams({ data: [stream], pagination: { cursor: "abc" } }, new Map([["549641692", "https://a"]]));
    expect(page.next).toBe("abc");
    expect(page.items[0]).toMatchObject({
      platform: "twitch",
      slug: "andullie",
      avatarUrl: "https://a",
      thumbnailUrl: "https://p/live_user_andullie-440x248.jpg",
      category: { id: 509658, name: "Just Chatting" },
    });
    expect(parseHelixStreams({ data: [], pagination: { cursor: "abc" } }, new Map()).next).toBeNull();
  });
});
