import { describe, expect, it } from "vitest";
import { applySevenTvChange, parseSevenTvEmotes } from "./thirdParty/sevenTv";
import { parseKickEmoteSets, parseSubAccess } from "./unofficial/kickEmotes";

// Shapes captured 2026-10-05 from kick.com/emotes/pixelfox, 7tv.io/v3/users/kick/1234567; trimmed.
const kickSets = [
  {
    id: 1879755,
    slug: "pixelfox",
    user: { username: "PixelFox", profile_pic: "https://files.kick.com/images/user/1234567/profile_image/x.webp" },
    emotes: [
      { id: 4998030, channel_id: 1879755, name: "pixelfoxBass", subscribers_only: true },
      { id: 4998031, channel_id: 1879755, name: "pixelfoxHi", subscribers_only: false },
    ],
  },
  {
    id: 99,
    slug: "rivercat",
    user: { username: "rivercat" },
    emotes: [
      { id: 5, name: "rivercatLove", subscribers_only: true },
      { id: 6, name: "rivercatFree", subscribers_only: false },
    ],
  },
  { id: "Global", name: "Global", emotes: [{ id: 3753119, channel_id: null, name: "asmonSmash", subscribers_only: false }] },
  { id: "Emoji", name: "Emojis", emotes: [{ id: 1730752, channel_id: null, name: "emojiAngel", subscribers_only: false }] },
];

describe("parseKickEmoteSets", () => {
  it("orders the channel first and locks its sub emotes for non-subscribers", () => {
    const sets = parseKickEmoteSets(kickSets, "pixelfox", false);
    expect(sets.map((s) => s.label)).toEqual(["PixelFox", "rivercat", "Global", "Emojis"]);
    expect(sets[0]?.emotes.map((e) => [e.name, e.locked])).toEqual([
      ["pixelfoxBass", true],
      ["pixelfoxHi", false],
    ]);
    // Another channel's set lists its sub emotes (the viewer is subscribed there), unlocked.
    expect(sets[1]?.emotes.map((e) => [e.name, e.locked])).toEqual([["rivercatLove", false]]);
    expect(sets[0]?.emotes[0]).toMatchObject({ kickId: 4998030, url: "https://files.kick.com/emotes/4998030/fullsize" });
  });

  it("unlocks the channel's sub emotes for subscribers", () => {
    expect(parseKickEmoteSets(kickSets, "pixelfox", true)[0]?.emotes.every((e) => !e.locked)).toBe(true);
  });

  it("reads sub access from /me", () => {
    expect(parseSubAccess({ subscription: { id: 1 } })).toBe(true);
    expect(parseSubAccess({ subscription: null, channel_roles: { is_broadcaster: true } })).toBe(true);
    expect(parseSubAccess({ subscription: null, is_broadcaster: true })).toBe(true);
    expect(parseSubAccess({ subscription: null })).toBe(false);
  });

  it("reads /me as Kick sends it: the broadcaster has no subscription, a subscriber has one, a plain viewer neither", () => {
    const rest = { is_super_admin: false, is_following: true, banned: null, celebrations: [], has_chatted: true };
    expect(parseSubAccess({ ...rest, subscription: null, is_broadcaster: true, is_moderator: true })).toBe(true);
    const subscription = {
      channel: { slug: "rivercat", username: "rivercat" },
      origin: "stripe",
      duration: 7,
      type: "subscription",
      status: "active",
      expires_at: "2026-11-10T20:30:48.236459Z",
    };
    expect(parseSubAccess({ ...rest, subscription, is_broadcaster: false, is_moderator: false })).toBe(true);
    expect(parseSubAccess({ ...rest, subscription: null, is_broadcaster: false, is_moderator: false })).toBe(false);
  });
});

describe("parseSevenTvEmotes", () => {
  const set = {
    emotes: [
      {
        id: "01EZPFKAH8000FNWX000ADZW5H",
        name: "Okayeg",
        flags: 0,
        data: { flags: 0, host: { url: "//cdn.7tv.app/emote/01EZPFKAH8000FNWX000ADZW5H" } },
      },
      {
        id: "01GB2S4T8G0006MWHKJ2D2EJHH",
        name: "RainTime",
        flags: 1,
        data: { host: { url: "//cdn.7tv.app/emote/01GB2S4T8G0006MWHKJ2D2EJHH" } },
      },
      { id: "01EVIL0000000000000000000", name: "evil", data: { host: { url: "//evil.example/emote/x" } } },
      // Same name twice in one set (seen in pixelfox's): the first wins.
      { id: "01DUPE0000000000000000000", name: "Okayeg", data: { host: { url: "//cdn.7tv.app/emote/01DUPE0000000000000000000" } } },
    ],
  };

  it("reads emotes on 7TV's CDN, with zero-width flags", () => {
    const emotes = parseSevenTvEmotes(set, "7tv-channel");
    expect(emotes.map((e) => [e.name, e.zeroWidth])).toEqual([
      ["Okayeg", false],
      ["RainTime", true],
    ]);
    expect(emotes[0]?.url).toBe("https://cdn.7tv.app/emote/01EZPFKAH8000FNWX000ADZW5H/1x.webp");
  });

  it("applies live emote_set.update add, rename, remove, replacement and ignores non-emote metadata", () => {
    const base = {
      id: "7tv-channel",
      label: "7TV Channel",
      source: "7tv-channel" as const,
      iconUrl: null,
      remoteId: "set-1",
      emotes: parseSevenTvEmotes(set, "7tv-channel"),
    };
    const added = applySevenTvChange(base, {
      actor: { display_name: "Mod" },
      // Non-emote metadata alongside an emote push must not reject the whole event.
      updated: [{ key: "capacity", old_value: 500, value: 600 }],
      pushed: [
        {
          key: "emotes",
          old_value: null,
          value: {
            id: "01NEW000000000000000000000",
            name: "KEKWait",
            flags: 0,
            data: {
              host: { url: "https://cdn.7tv.app/emote/01NEW000000000000000000000", files: [{ name: "1x.webp" }, { name: "2x.webp" }] },
            },
          },
        },
      ],
    });
    expect(added).not.toBeNull();
    expect(added!.changes.map((c) => [c.action, c.name, c.actor])).toEqual([["added", "KEKWait", "Mod"]]);
    expect(added!.set.emotes.find((e) => e.name === "KEKWait")).toMatchObject({
      url: "https://cdn.7tv.app/emote/01NEW000000000000000000000/1x.webp",
      previewUrl: "https://cdn.7tv.app/emote/01NEW000000000000000000000/2x.webp",
    });

    // Replacing an emote of the same name swaps in the new one.
    const replaced = applySevenTvChange(added!.set, {
      pushed: [
        {
          key: "emotes",
          old_value: null,
          value: {
            id: "01NEW200000000000000000000",
            name: "KEKWait",
            data: { host: { url: "//cdn.7tv.app/emote/01NEW200000000000000000000" } },
          },
        },
      ],
    });
    expect(replaced!.set.emotes.filter((e) => e.name === "KEKWait")).toHaveLength(1);
    expect(replaced!.set.emotes.find((e) => e.name === "KEKWait")?.url).toContain("01NEW200000000000000000000");

    // Unparseable emote push returns null so the caller falls back to a direct emote-set fetch.
    expect(applySevenTvChange(base, { pushed: [{ key: "emotes", value: { broken: true } }] })).toBeNull();
  });
});
