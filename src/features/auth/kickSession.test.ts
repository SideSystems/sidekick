import { describe, expect, it, vi } from "vitest";
import { useKickLogin } from "@/lib/platform";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));

const { kickSessionPossible, loadKickLoginAvailable } = await import("./kickSession");

describe("loadKickLoginAvailable", () => {
  it("stores the backend's answer, which decides whether a kick.com session is possible", async () => {
    call.mockResolvedValue(false);
    await loadKickLoginAvailable();
    expect(call).toHaveBeenCalledWith("kick_login_available");
    expect(useKickLogin.getState().available).toBe(false);
    expect(kickSessionPossible()).toBe(false);
    call.mockResolvedValue(true);
    await loadKickLoginAvailable();
    expect(kickSessionPossible()).toBe(true);
  });

  it("keeps the default when the call fails", async () => {
    useKickLogin.setState({ available: true });
    call.mockRejectedValue(new Error("x"));
    await loadKickLoginAvailable();
    expect(useKickLogin.getState().available).toBe(true);
  });
});
