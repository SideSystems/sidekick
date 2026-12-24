import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nativePlayersSideBySide } from "./engineChoice";
import { keepFrontPlayer, usePlayerDock } from "./miniPlayer";
import { registerNativePlayer } from "./playerHandoff";

vi.mock("./engineChoice", async (original) => ({ ...(await original<object>()), nativePlayersSideBySide: vi.fn() }));

describe("leaving a channel for another panel", () => {
  let unregister = () => {};
  afterEach(() => unregister());
  beforeEach(() => usePlayerDock.setState({ slug: "rivercat", slot: null, kept: ["xqc"] }));

  it("keeps a stream in mpv playing behind, where several can play", () => {
    vi.mocked(nativePlayersSideBySide).mockReturnValue(true);
    unregister = registerNativePlayer("rivercat");
    expect(keepFrontPlayer()).toBe(true);
    expect(usePlayerDock.getState()).toMatchObject({ slug: null, kept: ["rivercat", "xqc"] });
  });

  it("does not where mpv plays one at a time", () => {
    vi.mocked(nativePlayersSideBySide).mockReturnValue(false);
    unregister = registerNativePlayer("rivercat");
    expect(keepFrontPlayer()).toBe(false);
    expect(usePlayerDock.getState()).toMatchObject({ slug: "rivercat", kept: ["xqc"] });
  });

  it("always keeps one in a <video>", () => {
    vi.mocked(nativePlayersSideBySide).mockReturnValue(false);
    expect(keepFrontPlayer()).toBe(true);
  });
});
