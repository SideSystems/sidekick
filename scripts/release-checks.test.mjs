import { describe, expect, test } from "vitest";
import { missingVariables, nightlyVersion, parseArgs, versionErrors } from "./release-checks.mjs";

describe("parseArgs", () => {
  test("reads the platform and the flags", () => {
    expect(parseArgs(["--platform", "linux", "--unsigned"])).toEqual({
      platform: "linux",
      publish: false,
      noProxy: false,
      unsigned: true,
      nightly: false,
      notes: null,
    });
  });

  test("builds today's platforms without --platform", () => {
    expect(parseArgs([]).platform).toBeNull();
  });

  test("reads --notes=", () => {
    expect(parseArgs(["--publish", "--notes=Fixes"])).toMatchObject({ publish: true, notes: "Fixes" });
  });

  test("reads --nightly", () => {
    expect(parseArgs(["--nightly"]).nightly).toBe(true);
  });

  test("refuses an unknown platform", () => {
    expect(() => parseArgs(["--platform", "mac"])).toThrow(/--platform/);
  });
});

describe("missingVariables", () => {
  test("a proxy build needs the Kick client ID, the proxy and the Twitch client ID", () => {
    expect(missingVariables(false, () => "")).toEqual(["KICK_CLIENT_ID", "KICK_AUTH_PROXY", "TWITCH_CLIENT_ID"]);
  });

  test("a --no-proxy build needs none of them", () => {
    expect(missingVariables(true, () => "")).toEqual([]);
  });

  test("set variables are not missing", () => {
    expect(missingVariables(false, (name) => (name === "TWITCH_CLIENT_ID" ? "" : "x"))).toEqual(["TWITCH_CLIENT_ID"]);
  });
});

describe("versionErrors", () => {
  const same = { tag: "v0.8.41", tauri: "0.8.41", cargo: "0.8.41", pkg: "0.8.41", hasNotes: true, strict: true };

  test("nothing to report when everything agrees", () => {
    expect(versionErrors(same)).toEqual({ errors: [], warnings: [] });
  });

  test("a tag for another version is an error in CI", () => {
    const { errors } = versionErrors({ ...same, tag: "v0.9.0" });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("v0.9.0");
  });

  test("a version mismatch names each file", () => {
    const { errors } = versionErrors({ ...same, cargo: "0.8.40" });
    expect(errors[0]).toMatch(/Cargo\.toml 0\.8\.40/);
  });

  test("outside CI a mismatch is only a warning", () => {
    expect(versionErrors({ ...same, tag: null, pkg: "0.8.40", strict: false })).toEqual({
      errors: [],
      warnings: [expect.stringContaining("package.json 0.8.40")],
    });
  });

  test("missing release notes are an error in CI", () => {
    expect(versionErrors({ ...same, hasNotes: false }).errors).toEqual([expect.stringContaining("release-notes/0.8.41.md")]);
  });

  test("missing release notes are not reported outside CI", () => {
    expect(versionErrors({ ...same, tag: null, hasNotes: false, strict: false })).toEqual({ errors: [], warnings: [] });
  });
});

describe("nightlyVersion", () => {
  test("adds the UTC date and the run number", () => {
    expect(nightlyVersion("1.0.0", new Date("2027-01-02T02:00:00Z"), 5)).toBe("1.0.0-nightly.20270102.5");
  });

  test("uses the UTC day, not the local one", () => {
    expect(nightlyVersion("1.0.0", new Date("2027-01-02T23:30:00-05:00"), 1)).toBe("1.0.0-nightly.20270103.1");
  });
});
