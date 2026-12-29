import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));
const { getCurrentUser } = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));
vi.mock("@/kick/official/users", () => ({ getCurrentUser }));

const { bootSession, handleUnauthorized, signIn, signOut, useSession } = await import("./session");
const { markKickSessionExpired, useKickSession } = await import("./kickSession");
const { useSessionLost } = await import("./sessionLost");

const lost = () => useSessionLost.getState().lost;

beforeEach(() => {
  call.mockReset();
  getCurrentUser.mockReset().mockResolvedValue({ id: 1, name: "someone" });
  useSessionLost.setState({ lost: false });
  useSession.setState({ phase: "signed_in" });
  useKickSession.setState({ status: "connected" });
});

describe("the notice that Kick ended the session", () => {
  it("shows when the kick.com session or the sign-in is lost", async () => {
    call.mockResolvedValue({ hasSession: false });
    markKickSessionExpired();
    expect(lost()).toBe(true);
    useSessionLost.setState({ lost: false });
    expect(await handleUnauthorized()).toBe(true);
    expect(lost()).toBe(true);
  });

  it("ignores an `unauthorized` that is not about the Kick sign-in", async () => {
    call.mockResolvedValue({ hasSession: true });
    expect(await handleUnauthorized()).toBe(false);
    expect(useSession.getState().phase).toBe("signed_in");
    expect(lost()).toBe(false);
  });

  it("shows when Kick refuses the saved session only after an offline start", async () => {
    vi.useFakeTimers();
    let online = false;
    call.mockImplementation(async (command: string) => {
      if (command === "auth_status") return { credentialsConfigured: true, hasSession: true };
      if (!online) throw new KickError("network", "offline");
      return false;
    });
    await bootSession();
    expect(useSession.getState().phase).toBe("restoring");
    expect(lost()).toBe(false);
    online = true;
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    expect(useSession.getState().phase).toBe("signed_out");
    expect(lost()).toBe(true);
  });

  it("stays away while the sign-in is kept but the profile is refused, and tries again", async () => {
    vi.useFakeTimers();
    call.mockImplementation(async (command: string) =>
      command === "auth_status" ? { credentialsConfigured: true, hasSession: true } : true,
    );
    getCurrentUser.mockRejectedValueOnce(new KickError("unauthorized", "unauthorized"));
    await bootSession();
    expect(useSession.getState().phase).toBe("restoring");
    expect(lost()).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    expect(useSession.getState().phase).toBe("signed_in");
  });

  it("stays away when there was no session to lose", async () => {
    call.mockResolvedValue({ hasSession: false });
    useKickSession.setState({ status: "disconnected" });
    useSession.setState({ phase: "signed_out" });
    markKickSessionExpired();
    await handleUnauthorized();
    expect(lost()).toBe(false);
  });

  it("goes away on a sign-out and on a sign-in", async () => {
    call.mockResolvedValue(true);
    useSessionLost.setState({ lost: true });
    await signOut();
    expect(lost()).toBe(false);
    useSessionLost.setState({ lost: true });
    await signIn("app");
    expect(lost()).toBe(false);
  });

  it.each(["signed_in", "signed_out"] as const)(
    "goes away once Kick accepts the sign-in from %s, even if the profile does not load at first",
    async (phase) => {
      call.mockResolvedValue(true);
      useSession.setState({ phase });
      getCurrentUser.mockRejectedValueOnce(new KickError("network", "offline"));
      useSessionLost.setState({ lost: true });
      await signIn("app");
      expect(useSession.getState().phase).toBe("signed_in");
      expect(lost()).toBe(false);
    },
  );

  it("does not come from a check that a new sign-in has overtaken", async () => {
    let answer = (_: unknown) => {};
    call.mockImplementation((command: string) =>
      command === "auth_status" ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(true),
    );
    const check = handleUnauthorized();
    await signIn("app");
    answer({ hasSession: false });
    expect(await check).toBe(false);
    expect(useSession.getState().phase).toBe("signed_in");
    expect(lost()).toBe(false);
  });

  it("does not come from a restore that answers while a sign-out is still running", async () => {
    let restored = (_: unknown) => {};
    let signedOut = (_: unknown) => {};
    call.mockImplementation((command: string) => {
      if (command === "auth_status") return Promise.resolve({ credentialsConfigured: true, hasSession: true });
      if (command === "auth_restore") return new Promise((resolve) => (restored = resolve));
      if (command === "auth_sign_out") return new Promise((resolve) => (signedOut = resolve));
      return Promise.resolve(false);
    });
    const boot = bootSession();
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith("auth_restore"));
    const out = signOut();
    restored(false);
    await boot;
    expect(lost()).toBe(false);
    signedOut(null);
    await out;
    expect(useSession.getState().phase).toBe("signed_out");
    expect(lost()).toBe(false);
  });

  it("leaves the user signed out when a restore started during the sign-out answers after it", async () => {
    let signedOut = (_: unknown) => {};
    let profile = (_: unknown) => {};
    call.mockImplementation((command: string) =>
      command === "auth_sign_out" ? new Promise((resolve) => (signedOut = resolve)) : Promise.resolve(true),
    );
    getCurrentUser
      .mockRejectedValueOnce(new KickError("network", "offline"))
      .mockImplementationOnce(() => new Promise((resolve) => (profile = resolve)));
    const out = signOut();
    const again = signIn("app");
    await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalledTimes(2));
    signedOut(null);
    await out;
    profile({ id: 1, name: "someone" });
    await again;
    expect(useSession.getState().phase).toBe("signed_out");
    expect(lost()).toBe(false);
  });

  it("leaves the user signed out when the profile of a sign-in arrives after the sign-out", async () => {
    let profile = (_: unknown) => {};
    call.mockResolvedValue(true);
    getCurrentUser.mockImplementationOnce(() => new Promise((resolve) => (profile = resolve)));
    const again = signIn("app");
    await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
    await signOut();
    profile({ id: 1, name: "someone" });
    await again;
    expect(useSession.getState()).toMatchObject({ phase: "signed_out", user: null });
  });

  it("does not come from a sign-in cancelled after a sign-out", async () => {
    let cancel = (_: unknown) => {};
    call.mockImplementation((command: string) =>
      command === "auth_sign_in" ? new Promise((_, reject) => (cancel = reject)) : Promise.resolve(false),
    );
    const again = signIn("app");
    await signOut();
    cancel(new KickError("auth_cancelled", "cancelled"));
    await again;
    expect(useSession.getState().phase).toBe("signed_out");
    expect(lost()).toBe(false);
  });

  it("goes on restoring when the sign-out fails", async () => {
    useSession.setState({ phase: "restoring" });
    call.mockImplementation((command: string) =>
      command === "auth_sign_out" ? Promise.reject(new KickError("storage", "locked")) : Promise.resolve(true),
    );
    await expect(signOut()).rejects.toThrow("locked");
    await vi.waitFor(() => expect(useSession.getState().phase).toBe("signed_in"));
  });

  it("does not come from a restore that a sign-in and a sign-out have overtaken", async () => {
    vi.useFakeTimers();
    let answer = (_: unknown) => {};
    let asked = 0;
    call.mockImplementation((command: string) => {
      if (command !== "auth_status") return Promise.resolve(true);
      asked += 1;
      if (asked === 1) return Promise.resolve({ credentialsConfigured: true, hasSession: true });
      return new Promise((resolve) => (answer = resolve));
    });
    getCurrentUser.mockRejectedValueOnce(new KickError("unauthorized", "unauthorized"));
    const boot = bootSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toBe(2);
    await signIn("app");
    answer({ hasSession: true });
    await boot;
    expect(useSession.getState().phase).toBe("signed_in");
    await signOut();
    call.mockResolvedValue(false);
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    expect(useSession.getState().phase).toBe("signed_out");
    expect(lost()).toBe(false);
  });

  it.each(["auth_cancelled", "auth_timeout"] as const)("keeps the earlier sign-in and the notice after %s", async (kind) => {
    useSessionLost.setState({ lost: true });
    call.mockImplementation(async (command: string) => {
      if (command === "auth_sign_in") throw new KickError(kind, kind);
      return command === "auth_restore";
    });
    await signIn("app");
    expect(useSession.getState().phase).toBe("signed_in");
    expect(lost()).toBe(true);
  });
});
