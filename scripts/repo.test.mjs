import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { NIGHTLY_REPO, RELEASES_REPO, nightlyUrlErrors, updaterUrlErrors } from "./repo.mjs";

const updater = readFileSync(new URL("../src-tauri/src/updater.rs", import.meta.url), "utf8");

describe("updaterUrlErrors", () => {
  test("the updater and the release script name the same repository", () => {
    expect(updaterUrlErrors(updater, RELEASES_REPO)).toEqual([]);
  });

  test("the nightly constants name the nightly repository", () => {
    expect(nightlyUrlErrors(updater, NIGHTLY_REPO)).toEqual([]);
    expect(nightlyUrlErrors(updater, "someone/else")).toHaveLength(3);
  });

  test("names every updater constant that points elsewhere", () => {
    const errors = updaterUrlErrors(updater, "someone/else");
    expect(errors).toHaveLength(4);
    for (const name of ["MANIFEST_URL", "RELEASES_URL", "DOWNLOAD_PREFIX", "RELEASE_PAGE_PREFIX"]) {
      expect(errors.some((error) => error.includes(name))).toBe(true);
    }
  });
});
