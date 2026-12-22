import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";

const calls: Record<string, (args?: Record<string, unknown>) => unknown> = {};
vi.mock("@/lib/ipc", () => ({ call: vi.fn(async (command: string, args?: Record<string, unknown>) => calls[command]?.(args)) }));
vi.mock("@/lib/open", () => ({ openExternal: vi.fn(async () => undefined) }));

const { useTwitchSession, startTwitchSignIn, cancelTwitchSignIn, helix, restoreTwitchSession } = await import("./session");

describe("Twitch session", () => {
  beforeEach(() => {
    useTwitchSession.setState({ phase: "signed-out" });
    for (const key of Object.keys(calls)) delete calls[key];
  });

  it("goes from signed out through pending (showing the code) to signed in", async () => {
    let polls = 0;
    calls.twitch_device_start = () => ({
      device_code: "D",
      user_code: "ABCD",
      verification_uri: "https://www.twitch.tv/activate",
      expires_in: 60,
      interval: 0,
    });
    calls.twitch_device_poll = () => (++polls < 2 ? null : { login: "matysek69", user_id: "95513195" });
    const seen: string[] = [];
    const stop = useTwitchSession.subscribe((s) => seen.push(s.phase === "pending" ? `pending:${s.userCode}` : s.phase));
    await startTwitchSignIn();
    stop();
    expect(seen).toContain("pending:ABCD");
    expect(useTwitchSession.getState()).toMatchObject({ phase: "signed-in", login: "matysek69", userId: "95513195" });
  });

  it("restores a stored session on start", async () => {
    calls.twitch_session = () => ({ login: "a", user_id: "1" });
    await restoreTwitchSession();
    expect(useTwitchSession.getState()).toMatchObject({ phase: "signed-in", login: "a" });
  });

  it("keeps the session from before when signing in again is cancelled", async () => {
    calls.twitch_session = () => ({ login: "a", user_id: "1", scopes: ["chat:read"] });
    useTwitchSession.setState({ phase: "pending", userCode: "ABCD", verificationUri: "https://www.twitch.tv/activate" }, true);
    cancelTwitchSignIn();
    await vi.waitFor(() => expect(useTwitchSession.getState()).toMatchObject({ phase: "signed-in", login: "a", scopes: ["chat:read"] }));
  });

  it("never says signed out when signing in again fails before the code", async () => {
    calls.twitch_session = () => ({ login: "a", user_id: "1" });
    calls.twitch_device_start = () => {
      throw new KickError("network", "offline");
    };
    useTwitchSession.setState({ phase: "signed-in", login: "a", userId: "1" }, true);
    const seen: string[] = [];
    const stop = useTwitchSession.subscribe((s) => seen.push(s.phase));
    await startTwitchSignIn();
    await vi.waitFor(() => expect(seen).toEqual(["signed-in"]));
    stop();
  });

  it("drops to signed out when Helix says the session is gone", async () => {
    useTwitchSession.setState({ phase: "signed-in", login: "a", userId: "1" });
    calls.twitch_helix = () => {
      throw new KickError("unauthorized", "unauthorized");
    };
    await expect(helix("/users", [])).rejects.toThrow();
    expect(useTwitchSession.getState().phase).toBe("signed-out");
  });
});
