import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { mergeFragments } from "./ci-manifest.mjs";
import { publicKeyFromUpdater } from "./signing.mjs";
import { RELEASE_SIGNATURE, THROWAWAY_SIGNATURE } from "./signatures.fixture.mjs";

const publicKey = publicKeyFromUpdater(readFileSync(join(import.meta.dirname, "..", "src-tauri", "src", "updater.rs"), "utf8"));

const windows = (signature = RELEASE_SIGNATURE, version = "0.9.0") => ({
  version,
  notes: "Notes",
  url: `https://example.test/v${version}/SideKick_${version}_Setup.exe`,
  signature,
  platforms: {},
});
const linux = (signature = RELEASE_SIGNATURE, version = "0.9.0") => ({
  version,
  notes: "Notes",
  platforms: { "linux-x86_64": { url: `https://example.test/v${version}/SideKick_${version}_amd64.AppImage`, signature } },
});

describe("mergeFragments", () => {
  test("joins the Windows and the Linux fragment of one version", () => {
    const manifest = mergeFragments([linux(), windows()], publicKey, { unsigned: false });
    expect(manifest.version).toBe("0.9.0");
    expect(manifest.url).toContain("Setup.exe");
    expect(manifest.platforms["linux-x86_64"].url).toContain("AppImage");
  });

  test("refuses a manifest without the Windows entry", () => {
    expect(() => mergeFragments([linux()], publicKey, { unsigned: false })).toThrow(/no Windows entry/);
  });

  test("refuses fragments of different versions", () => {
    expect(() => mergeFragments([windows(), linux(RELEASE_SIGNATURE, "0.9.1")], publicKey, { unsigned: false })).toThrow(/0\.9\.1/);
  });

  test("refuses a signature made with another key", () => {
    expect(() => mergeFragments([windows(), linux(THROWAWAY_SIGNATURE)], publicKey, { unsigned: false })).toThrow(/7CC33592C6D3BB03/);
  });

  test("an unsigned dry run skips the key check", () => {
    expect(mergeFragments([windows(""), linux("")], publicKey, { unsigned: true }).url).toContain("Setup.exe");
  });
});
