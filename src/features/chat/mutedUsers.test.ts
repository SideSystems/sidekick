import { beforeEach, expect, it, vi } from "vitest";
import { useKickSession } from "@/features/auth/kickSession";
import { muteUser } from "@/kick/unofficial/silencedUsers";
import { muteChatter, useMutedUsers } from "./mutedUsers";

vi.mock("@/kick/unofficial/silencedUsers", () => ({ getMutedUsers: vi.fn(), muteUser: vi.fn(async () => undefined), unmuteUser: vi.fn() }));

const anna = { id: 42, username: "Anna" };

beforeEach(() => {
  vi.mocked(muteUser).mockClear();
  useMutedUsers.setState({ users: [] });
  useKickSession.setState({ status: "connected" });
});

it("mutes a Kick chatter", () => {
  expect(muteChatter(anna, "kick")).toBe(true);
  expect(muteUser).toHaveBeenCalledWith(42);
});

it("never sends a Twitch chatter's id to Kick's mute list", () => {
  expect(muteChatter(anna, "twitch")).toBe(false);
  expect(muteUser).not.toHaveBeenCalled();
  expect(useMutedUsers.getState().users).toEqual([]);
});
