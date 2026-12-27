import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ platform: "macos", setFullscreen: vi.fn(async () => undefined) }));
vi.mock("@/lib/platform", () => ({
  get platform() {
    return mocks.platform;
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isFullscreen: async () => true, setFullscreen: mocks.setFullscreen }),
}));

import { useUi } from "@/app/ui";
import { uncoverPage } from "./fullscreen";

describe("uncoverPage", () => {
  beforeEach(() => {
    mocks.setFullscreen.mockClear();
    vi.stubGlobal("document", { fullscreenElement: null });
    useUi.setState({ immersive: true, bigPicture: false });
  });

  it("takes the window out of fullscreen on macOS even in immersive mode", async () => {
    mocks.platform = "macos";
    await uncoverPage();
    expect(mocks.setFullscreen).toHaveBeenCalledWith(false);
    expect(useUi.getState().immersive).toBe(false);
  });

  it("leaves immersive mode alone elsewhere, where only the element covers the page", async () => {
    mocks.platform = "windows";
    await uncoverPage();
    expect(mocks.setFullscreen).not.toHaveBeenCalled();
    expect(useUi.getState().immersive).toBe(true);
  });
});
