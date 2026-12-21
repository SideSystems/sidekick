import { describe, expect, it, vi } from "vitest";

const pages: Record<string, unknown> = {
  "": { data: [{ broadcaster_id: "1", broadcaster_login: "anna", broadcaster_name: "Anna" }], pagination: { cursor: "c2" } },
  c2: { data: [{ broadcaster_id: "2", broadcaster_login: "bob", broadcaster_name: "Bob" }], pagination: {} },
};
const seenQueries: Array<Array<[string, string]>> = [];
vi.mock("./session", () => ({
  helix: vi.fn(async (_path: string, query: Array<[string, string]>) => {
    seenQueries.push(query);
    return pages[query.find(([k]) => k === "after")?.[1] ?? ""];
  }),
}));
vi.mock("./live", () => ({
  getTwitchUsers: vi.fn(async () => ({
    identities: [{ slug: "anna", userId: 1, name: "Anna", avatarUrl: "https://a", platform: "twitch" }],
    streams: [],
  })),
}));

const { getTwitchFollows } = await import("./follows");

describe("getTwitchFollows", () => {
  it("reads every page and fills avatars where Twitch has them", async () => {
    const follows = await getTwitchFollows("95513195");
    expect(follows).toEqual([
      { slug: "anna", userId: 1, name: "Anna", avatarUrl: "https://a", platform: "twitch" },
      { slug: "bob", userId: 2, name: "Bob", avatarUrl: null, platform: "twitch" },
    ]);
    expect(seenQueries[0]).toContainEqual(["user_id", "95513195"]);
    expect(seenQueries[1]).toContainEqual(["after", "c2"]);
  });
});
