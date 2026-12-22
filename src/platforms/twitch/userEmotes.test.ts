import { describe, expect, it, vi } from "vitest";

const helix = vi.fn();
vi.mock("./session", () => ({ helix }));
const { loadTwitchUserEmotes } = await import("./userEmotes");

const emote = (id: string, name: string, owner_id: string, emote_type = "subscriptions") => ({ id, name, owner_id, emote_type });

describe("loadTwitchUserEmotes", () => {
  it("reads every page and groups by channel: the open one, the others, Twitch's own", async () => {
    helix.mockImplementation(async (path: string, query: Array<[string, string]>) => {
      if (path === "/users")
        return {
          data: [
            { id: "7", display_name: "Anna", profile_image_url: "https://a/7.png" },
            { id: "9", display_name: "Zoe", profile_image_url: "" },
          ],
        };
      return query.some(([k]) => k === "after")
        ? { data: [emote("4", "zoeHi", "9"), emote("5", ":-?\\)", "0", "smilies")], pagination: {} }
        : { data: [emote("25", "Kappa", "0", "globals"), emote("3", "annaLove", "7")], pagination: { cursor: "next" } };
    });
    const sets = await loadTwitchUserEmotes("1", "9");
    expect(sets.map((s) => [s.label, s.emotes.map((e) => e.name)])).toEqual([
      ["Zoe", ["zoeHi"]],
      ["Anna", ["annaLove"]],
      ["Twitch", ["Kappa"]],
    ]);
  });

  it("keeps the emotes when the channel names do not load", async () => {
    helix.mockImplementation(async (path: string) => {
      if (path === "/users") throw new Error("offline");
      return { data: [emote("3", "annaLove", "7")] };
    });
    const sets = await loadTwitchUserEmotes("1", "9");
    expect(sets.map((s) => [s.id, s.emotes.length])).toEqual([["twitch-global", 1]]);
  });
});
