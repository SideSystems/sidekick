import { describe, expect, it } from "vitest";
import { toUnbanRequest } from "./unbanRequests";

describe("toUnbanRequest", () => {
  it("reads a request the way kick.com's dashboard does", () => {
    expect(
      toUnbanRequest({
        id: "01a2",
        channel_id: 31234567,
        user: { id: 5, username: "someone", profile_picture: "https://files.kick.com/a.webp" },
        reason: "sorry",
        status: "pending",
        created_at: "2026-12-14T15:00:00Z",
        banned_by: { username: "a_mod" },
        ban: { created_at: "2026-12-13T10:00:00Z" },
      }),
    ).toEqual({
      id: "01a2",
      userId: 5,
      username: "someone",
      avatarUrl: "https://files.kick.com/a.webp",
      reason: "sorry",
      at: Date.parse("2026-12-14T15:00:00Z"),
      bannedBy: "a_mod",
      bannedAt: Date.parse("2026-12-13T10:00:00Z"),
    });
  });

  it("drops what it can't read, and images off Kick's hosts", () => {
    expect(toUnbanRequest({ id: 1 })).toBeNull();
    const r = toUnbanRequest({
      id: 7,
      user: { username: "x", profile_picture: "https://evil.example/a.png" },
      created_at: "2026-12-14T15:00:00Z",
    });
    expect(r).toMatchObject({ id: "7", avatarUrl: null, reason: "", bannedBy: null, bannedAt: null });
  });
});
