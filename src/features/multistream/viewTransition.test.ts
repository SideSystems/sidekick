import { describe, expect, it, vi } from "vitest";
import { shouldUseViewTransition, tileTransitionName, withViewTransition } from "./viewTransition";

describe("multistream view transitions", () => {
  it("disables view transitions and tile transition names on Linux to prevent WebKitGTK GstGL snapshot crashes", () => {
    expect(shouldUseViewTransition("linux")).toBe(false);
    expect(tileTransitionName("mullersie", "linux")).toBeUndefined();

    const change = vi.fn();
    withViewTransition(change, "linux");
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("keeps view transitions and sanitized tile names unchanged on Windows", () => {
    expect(shouldUseViewTransition("windows")).toBe(true);
    expect(tileTransitionName("mullersie", "windows")).toBe("multi-tile-mullersie");
    expect(tileTransitionName("twitch:xQc", "windows")).toBe("multi-tile-twitch_xqc");
  });

  it("skips the glide when asked to (the native player can't glide into a tile)", () => {
    const start = vi.fn((change: () => void) => change());
    vi.stubGlobal("document", { startViewTransition: start });
    const change = vi.fn();
    withViewTransition(change, "windows", false);
    expect(change).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    withViewTransition(change, "windows");
    expect(start).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
