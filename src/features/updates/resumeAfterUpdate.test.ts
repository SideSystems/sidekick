import { describe, expect, it } from "vitest";
import { placeToResume } from "./resumeAfterUpdate";

const NOW = 1_000_000_000;
const saved = (hash: string, ageMs = 60_000) => ({ hash, at: NOW - ageMs });

describe("placeToResume", () => {
  it("goes back to the channel that was open", () => {
    expect(placeToResume(saved("#/c/nightowl"), "", NOW)).toBe("#/c/nightowl");
    expect(placeToResume(saved("#/c/nightowl"), "#/", NOW)).toBe("#/c/nightowl");
  });

  it("does nothing without a note, or for a note about home", () => {
    expect(placeToResume(undefined, "", NOW)).toBeNull();
    expect(placeToResume(saved("#/"), "", NOW)).toBeNull();
    expect(placeToResume(saved(""), "", NOW)).toBeNull();
  });

  it("does nothing for an old note", () => {
    expect(placeToResume(saved("#/c/nightowl", 16 * 60_000), "", NOW)).toBeNull();
  });

  it("does not move someone who already opened a page of their own", () => {
    expect(placeToResume(saved("#/c/nightowl"), "#/following", NOW)).toBeNull();
  });

  it("ignores anything that is not an app route", () => {
    expect(placeToResume(saved("https://example.com"), "", NOW)).toBeNull();
  });
});
