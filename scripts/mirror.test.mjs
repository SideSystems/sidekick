import { describe, expect, test } from "vitest";
import { mirrorActive, mirrorManifest } from "./mirror.mjs";
import { LEGACY_RELEASES_REPO } from "./repo.mjs";

const NEW = "SideSystems/sidekick";
const manifest = {
  version: "1.0.0",
  notes: "Notes",
  url: `https://github.com/${NEW}/releases/download/v1.0.0/SideKick_1.0.0_Setup.exe`,
  signature: "windows-signature",
  platforms: {
    "linux-x86_64": {
      url: `https://github.com/${NEW}/releases/download/v1.0.0/SideKick_1.0.0_amd64.AppImage`,
      signature: "linux-signature",
    },
  },
};

describe("mirrorManifest", () => {
  test("moves every download URL to the old repository and keeps the rest", () => {
    const mirrored = mirrorManifest(manifest, NEW, LEGACY_RELEASES_REPO);
    const prefix = `https://github.com/${LEGACY_RELEASES_REPO}/releases/download/`;
    expect(mirrored.url).toBe(`${prefix}v1.0.0/SideKick_1.0.0_Setup.exe`);
    expect(mirrored.platforms["linux-x86_64"].url).toBe(`${prefix}v1.0.0/SideKick_1.0.0_amd64.AppImage`);
    expect(mirrored).toMatchObject({ version: "1.0.0", notes: "Notes", signature: "windows-signature" });
    expect(mirrored.platforms["linux-x86_64"].signature).toBe("linux-signature");
  });

  test("leaves the input untouched", () => {
    mirrorManifest(manifest, NEW, LEGACY_RELEASES_REPO);
    expect(manifest.url).toContain(NEW);
  });

  test("refuses a URL outside the new repository's downloads", () => {
    expect(() => mirrorManifest({ ...manifest, url: "https://example.test/SideKick.exe" }, NEW, LEGACY_RELEASES_REPO)).toThrow(
      /example\.test/,
    );
  });
});

describe("mirrorActive", () => {
  test("mirrors through the last day", () => {
    expect(mirrorActive(NEW, new Date("2027-06-30T23:00:00Z"))).toBe(true);
  });

  test("stops after 2027-06-30", () => {
    expect(mirrorActive(NEW, new Date("2027-07-01T00:00:00Z"))).toBe(false);
  });

  test("has nothing to mirror while releases still go to the old repository", () => {
    expect(mirrorActive(LEGACY_RELEASES_REPO, new Date("2027-01-01T00:00:00Z"))).toBe(false);
  });
});
