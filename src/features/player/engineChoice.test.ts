import { describe, expect, it } from "vitest";
import { chooseEngine, chooseMediaKind, reducerModeFor } from "./engineChoice";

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
