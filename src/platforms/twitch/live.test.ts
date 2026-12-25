import { describe, expect, it } from "vitest";
import { parseTwitchUsers } from "./live";

const raw = {
  data: {
    users: [
      {
        id: "993419763",
        login: "marvelrivals",
        displayName: "MarvelRivals",
        profileImageURL: "https://static-cdn.jtvnw.net/a-70x70.png",
        stream: {
          title: "Finals",
          viewersCount: 23662,
          createdAt: "2026-11-29T09:27:27Z",
          previewImageURL: "https://static-cdn.jtvnw.net/previews-ttv/live_user_marvelrivals-440x248.jpg",
          game: { id: "1264310518", name: "Marvel Rivals", slug: "marvel-rivals" },
        },
      },
      { id: "95513195", login: "matysek69", displayName: "Matysek69", profileImageURL: null, stream: null },
      null,
    ],
  },
};

describe("parseTwitchUsers", () => {
  it("names only the content Twitch stops the stream for", () => {
    const withLabels = (...labels: [string, string][]) =>
      parseTwitchUsers({
        data: {
          users: [
            {
              id: "1",
              login: "one",
              displayName: "One",
              profileImageURL: null,
              stream: {
                title: "",
                viewersCount: 1,
                createdAt: "2026-01-01T00:00:00Z",
                previewImageURL: null,
                game: null,
                contentClassificationLabels: labels.map(([id, localizedName]) => ({ id, localizedName })),
              },
            },
          ],
        },
      }).streams[0]?.contentWarnings;
    expect(withLabels(["ProfanityVulgarity", "Profanity"], ["Gambling", "Gambling"])).toEqual(["Gambling"]);
    expect(withLabels(["DebatedSocialIssuesAndPolitics", "Politics"])).toBeUndefined();
    expect(withLabels()).toBeUndefined();
  });

  it("maps users to identities and live ones to streams", () => {
    const { identities, streams } = parseTwitchUsers(raw);
    expect(identities).toEqual([
      {
        slug: "marvelrivals",
        userId: 993419763,
        name: "MarvelRivals",
        avatarUrl: "https://static-cdn.jtvnw.net/a-70x70.png",
        platform: "twitch",
      },
      { slug: "matysek69", userId: 95513195, name: "Matysek69", avatarUrl: null, platform: "twitch" },
    ]);
    expect(streams).toEqual([
      {
        platform: "twitch",
        slug: "marvelrivals",
        userId: 993419763,
        username: "MarvelRivals",
        avatarUrl: "https://static-cdn.jtvnw.net/a-70x70.png",
        title: "Finals",
        viewers: 23662,
        startedAt: "2026-11-29T09:27:27Z",
        thumbnailUrl: "https://static-cdn.jtvnw.net/previews-ttv/live_user_marvelrivals-440x248.jpg",
        category: { id: 1264310518, name: "Marvel Rivals", slug: "twitch:marvel-rivals" },
        mature: false,
      },
    ]);
  });

  it("tolerates a response without users", () => {
    expect(parseTwitchUsers({ errors: [{ message: "x" }] })).toEqual({ identities: [], streams: [] });
  });
});
