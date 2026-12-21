import { describe, expect, it } from "vitest";
import { twitchKeyFromUrl, twitchLoginFrom } from "./channel";

describe("Twitch channel names and links", () => {
  it("reads a login from a name or a channel link", () => {
    expect(twitchLoginFrom("Matysek69")).toBe("matysek69");
    expect(twitchLoginFrom("twitch.tv/matysek69")).toBe("matysek69");
    expect(twitchLoginFrom("https://www.twitch.tv/matysek69/")).toBe("matysek69");
  });

  it("is null for Twitch pages that are not channels", () => {
    expect(twitchLoginFrom("https://www.twitch.tv/directory")).toBeNull();
    expect(twitchLoginFrom("https://www.twitch.tv/x/clip/abc")).toBeNull();
    expect(twitchLoginFrom("https://www.twitch.tv/videos/123")).toBeNull();
    expect(twitchLoginFrom("a-b")).toBeNull();
  });

  it("turns only twitch.tv channel links into channel keys", () => {
    expect(twitchKeyFromUrl("https://www.twitch.tv/matysek69")).toBe("twitch:matysek69");
    expect(twitchKeyFromUrl("https://m.twitch.tv/shroud")).toBe("twitch:shroud");
    expect(twitchKeyFromUrl("https://kick.com/shroud")).toBeNull();
    expect(twitchKeyFromUrl("https://clips.twitch.tv/Abc")).toBeNull();
    expect(twitchKeyFromUrl("https://www.twitch.tv/shroud/clip/Abc")).toBeNull();
  });
});

describe("parseTwitchCardUser", () => {
  it("maps GQL's user to the chat's user card, the badges coming from chat", async () => {
    const { parseTwitchCardUser } = await import("./channel");
    const raw = {
      data: {
        user: {
          id: "95513195",
          login: "matysek69",
          displayName: "Matysek69",
          profileImageURL: "https://a",
          createdAt: "2015-07-07T21:40:32.457194Z",
        },
      },
    };
    expect(parseTwitchCardUser(raw, [{ name: "Sub", imageUrl: "https://b" }])).toEqual({
      id: 95513195,
      username: "Matysek69",
      slug: "matysek69",
      avatarUrl: "https://a",
      badges: [{ name: "Sub", imageUrl: "https://b" }],
      followingSince: null,
      subscribedMonths: 0,
      accountCreated: Date.parse("2015-07-07T21:40:32.457194Z"),
      role: null,
      ban: null,
    });
    expect(parseTwitchCardUser({ data: { user: null } }, [])).toBeNull();
  });
});
