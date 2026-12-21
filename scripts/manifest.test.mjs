import { describe, expect, test } from "vitest";
import { canPublishLinux, mergeManifest } from "./manifest.mjs";

describe("canPublishLinux", () => {
  test("not without a published manifest", () => {
    expect(canPublishLinux(null, "1.0.0")).toBe(false);
  });

  test("not when the manifest has no Windows url", () => {
    expect(canPublishLinux({ version: "1.0.0", notes: "", platforms: {} }, "1.0.0")).toBe(false);
  });

  test("not when the Windows url belongs to another version", () => {
    expect(canPublishLinux({ version: "0.9.0", notes: "", url: "W", signature: "WS" }, "1.0.0")).toBe(false);
  });

  test("once Windows is published for this version", () => {
    expect(canPublishLinux({ version: "1.0.0", notes: "", url: "W", signature: "WS", platforms: {} }, "1.0.0")).toBe(true);
  });
});

describe("mergeManifest", () => {
  const win = { url: "W", signature: "WS" };
  const lin = { url: "L", signature: "LS" };

  test("windows fills the top-level url and signature", () => {
    const a = mergeManifest(null, { version: "1.0.0", notes: "n", platform: "windows", asset: win });
    expect(a).toEqual({ version: "1.0.0", notes: "n", url: "W", signature: "WS", platforms: {} });
  });

  test("mergeManifest keeps the other platform", () => {
    const a = mergeManifest(null, { version: "1.0.0", notes: "n", platform: "windows", asset: win });
    const b = mergeManifest(a, { version: "1.0.0", notes: "n", platform: "linux-x86_64", asset: lin });
    expect(b).toEqual({ version: "1.0.0", notes: "n", url: "W", signature: "WS", platforms: { "linux-x86_64": lin } });
    expect(
      mergeManifest(b, { version: "1.0.0", notes: "n", platform: "windows", asset: { url: "W2", signature: "WS2" } }).platforms,
    ).toEqual({ "linux-x86_64": lin });
  });

  test("a new version drops the old version's assets", () => {
    const a = mergeManifest(null, { version: "1.0.0", notes: "n", platform: "windows", asset: win });
    const b = mergeManifest(a, { version: "1.0.0", notes: "n", platform: "linux-x86_64", asset: lin });
    const c = mergeManifest(b, { version: "1.0.1", notes: "", platform: "linux-x86_64", asset: lin });
    expect(c.url).toBeUndefined();
    expect(c.platforms).toEqual({ "linux-x86_64": lin });
  });
});
