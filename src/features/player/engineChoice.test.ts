import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { chooseEngine, chooseMediaKind, reducerModeFor } from "./engineChoice";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("chooseEngine", () => {
  const base = { platform: "linux", isKick: true, nativeAvailable: true, setting: "native" } as const;

  it("chooses mpv only on linux kick with native available and setting native", () => {
    expect(chooseEngine(base)).toBe("mpv");
    expect(chooseEngine({ ...base, platform: "windows" })).toBe("hls");
    expect(chooseEngine({ ...base, isKick: false })).toBe("hls");
    expect(chooseEngine({ ...base, nativeAvailable: false })).toBe("hls");
    expect(chooseEngine({ ...base, setting: "webkit" })).toBe("hls");
  });
});

describe("chooseMediaKind", () => {
  const base = { platform: "linux", native: true, nativeAvailable: true, setting: "native" } as const;

  it("chooses mpv only on linux, for a source it may open, with native available and setting native", () => {
    expect(chooseMediaKind(base)).toBe("mpv");
    expect(chooseMediaKind({ ...base, platform: "windows" })).toBe("hls");
    expect(chooseMediaKind({ ...base, native: false })).toBe("hls");
    expect(chooseMediaKind({ ...base, nativeAvailable: false })).toBe("hls");
    expect(chooseMediaKind({ ...base, setting: "webkit" })).toBe("hls");
  });
});

describe("reducerModeFor", () => {
  it("reducerModeFor maps engines to modes", () => {
    expect(reducerModeFor("mpv", "linux")).toBe("continuous");
    expect(reducerModeFor("hls", "linux")).toBe("seekOnly");
    expect(reducerModeFor("hls", "macos")).toBe("seekOnly");
    expect(reducerModeFor("hls", "windows")).toBe("continuous");
    expect(reducerModeFor("hls", "other")).toBe("continuous");
  });
});

describe("nativePlayerAvailable", () => {
  const linux = { platform: "linux", isKick: true, setting: "native" } as const;
  /** What the backend says to one player and to several beside each other. */
  let backend: { native_player_available: boolean; native_player_many: boolean };

  beforeEach(() => {
    vi.resetModules();
    vi.mocked(invoke).mockImplementation(async (command) => backend[command as keyof typeof backend]);
  });

  it("asks apart whether several can play beside each other: the GL area is too slow for that", async () => {
    backend = { native_player_available: true, native_player_many: false };
    const { engineKnownNow, nativePlayerAvailable } = await import("./engineChoice");
    expect(await nativePlayerAvailable()).toBe(true);
    expect(engineKnownNow(linux)).toBe("mpv");
    expect(engineKnownNow({ ...linux, many: true })).toBeNull();
    expect(await nativePlayerAvailable(true)).toBe(false);
  });

  it("remembers a yes for either, until the native player fails", async () => {
    backend = { native_player_available: true, native_player_many: true };
    const { engineKnownNow, markNativePlayerFailed, nativePlayerAvailable, nativePlayersSideBySide } = await import("./engineChoice");
    expect(await nativePlayerAvailable(true)).toBe(true);
    expect(engineKnownNow({ ...linux, many: true })).toBe("mpv");
    expect(nativePlayersSideBySide()).toBe(true);
    markNativePlayerFailed();
    expect(engineKnownNow({ ...linux, many: true })).toBe("hls");
    expect(nativePlayersSideBySide()).toBe(false);
    expect(await nativePlayerAvailable(true)).toBe(false);
  });
});
