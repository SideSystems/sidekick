import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";

const calls: Record<string, (args?: Record<string, unknown>) => unknown> = {};
vi.mock("@/lib/ipc", () => ({ call: vi.fn(async (command: string, args?: Record<string, unknown>) => calls[command]?.(args)) }));
vi.mock("@/lib/platform", () => ({ platform: "windows" }));
vi.mock("@/lib/open", () => ({ openExternal: vi.fn(async () => undefined) }));

const { openExternal } = await import("@/lib/open");
const { useTwitchSession, startTwitchSignIn, cancelTwitchSignIn, helix, restoreTwitchSession } = await import("./session");

describe("Twitch session", () => {
  beforeEach(() => {
    useTwitchSession.setState({ phase: "signed-out" });
    for (const key of Object.keys(calls)) delete calls[key];
    vi.mocked(openExternal).mockClear();
    // The window stays open.
    calls.open_twitch_sign_in = () => new Promise(() => undefined);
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

  const device = {
    device_code: "D",
    user_code: "ABCD",
    verification_uri: "https://www.twitch.tv/activate?device-code=ABCD",
    expires_in: 60,
    interval: 0,
  };

  it("confirms in the app's window, closes it afterwards and leaves the browser alone", async () => {
    const closed = vi.fn();
    calls.close_twitch_sign_in = closed;
    calls.twitch_device_start = () => device;
    calls.twitch_device_poll = () => ({ login: "a", user_id: "1" });
    await startTwitchSignIn();
    expect(closed).toHaveBeenCalledOnce();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("leaves the window of a newer attempt open when a cancelled one is confirmed late", async () => {
    const closed = vi.fn();
    calls.close_twitch_sign_in = closed;
    calls.twitch_device_start = () => device;
    let confirm: (user: unknown) => void = () => undefined;
    const asked = new Promise<void>((resolve) => {
      calls.twitch_device_poll = () => new Promise((answer) => ((confirm = answer), resolve()));
    });
    const old = startTwitchSignIn();
    await asked;
    cancelTwitchSignIn();
    closed.mockClear();
    confirm({ login: "a", user_id: "1" });
    await old;
    expect(closed).not.toHaveBeenCalled();
    expect(useTwitchSession.getState().phase).toBe("signed-out");
  });

  it("gives up once the window is closed without confirming, but still asks a last time", async () => {
    let polls = 0;
    calls.twitch_device_start = () => device;
    calls.open_twitch_sign_in = () => undefined;
    calls.twitch_device_poll = () => (++polls, null);
    await startTwitchSignIn();
    expect(polls).toBeGreaterThan(0);
    await vi.waitFor(() => expect(useTwitchSession.getState()).toEqual({ phase: "signed-out" }));
  });

  it("falls back to the browser when the window does not open", async () => {
    let polls = 0;
    calls.twitch_device_start = () => device;
    calls.open_twitch_sign_in = () => {
      throw new KickError("unknown", "no window");
    };
    calls.twitch_device_poll = () => (++polls < 5 ? null : { login: "a", user_id: "1" });
    await startTwitchSignIn();
    expect(openExternal).toHaveBeenCalledWith(device.verification_uri);
    expect(useTwitchSession.getState().phase).toBe("signed-in");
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
