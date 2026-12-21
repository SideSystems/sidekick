import { describe, expect, it } from "vitest";
import { ulid } from "./ulid";

describe("ulid", () => {
  it("is 26 Crockford base32 characters", () => {
    expect(ulid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it("encodes the time first, so later ids sort later", () => {
    expect(ulid(1_000).slice(0, 10) < ulid(2_000).slice(0, 10)).toBe(true);
    // The first character of a current timestamp is 0 or 1, like Kick's own ids (01M3PQ…).
    expect(ulid(Date.UTC(2026, 9, 7))).toMatch(/^01/);
  });

  it("differs between calls", () => {
    expect(ulid(5)).not.toBe(ulid(5));
  });
});
