import { describe, expect, it } from "vitest";
import { parseChannelUser } from "./channelUser";

describe("parseChannelUser", () => {
  // kick.com/api/v2/channels/pixelfox/users/dommiinik on 2026-10-05, trimmed.
  const raw = {
    id: 12989924,
    username: "dommiinik",
    slug: "dommiinik",
    profile_pic: "https://files.kick.com/images/user/12989924/profile_image/x-medium.webp",
    is_staff: false,
    is_channel_owner: false,
    is_moderator: false,
    badges_v2: [
      { name: "level", image_url: "https://ext.cdn.kick.com/chat/badges/37_x.png" },
      { name: "bad", image_url: "https://evil.example/x.png" },
    ],
    following_since: "2026-01-18T15:46:38.000000Z",
    created_at: "2023-07-09T21:09:20.000000Z",
    subscribed_for: 6,
    banned: null,
  };

  it("reads the card and keeps only Kick-hosted images", () => {
    expect(parseChannelUser(raw)).toEqual({
      id: 12989924,
      username: "dommiinik",
      slug: "dommiinik",
      avatarUrl: raw.profile_pic,
      badges: [{ name: "level", imageUrl: "https://ext.cdn.kick.com/chat/badges/37_x.png" }],
      followingSince: Date.UTC(2026, 0, 18, 15, 46, 38),
      subscribedMonths: 6,
      accountCreated: Date.UTC(2023, 6, 9, 21, 9, 20),
      role: null,
      ban: null,
    });
  });

  it("tells a ban from a running timeout and ignores one that has run out", () => {
    const future = new Date(Date.now() + 10 * 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(parseChannelUser({ ...raw, banned: { permanent: true } }).ban).toEqual({ permanent: true, expiresAt: null });
    expect(parseChannelUser({ ...raw, banned: { permanent: false, expires_at: future } }).ban).toEqual({
      permanent: false,
      expiresAt: Date.parse(future),
    });
    expect(parseChannelUser({ ...raw, banned: { permanent: false, expires_at: past } }).ban).toBeNull();
  });

  it("treats a missing follow as not following", () => {
    expect(parseChannelUser({ ...raw, following_since: null, is_moderator: true }).followingSince).toBeNull();
    expect(parseChannelUser({ ...raw, is_moderator: true }).role).toBe("moderator");
  });
});
