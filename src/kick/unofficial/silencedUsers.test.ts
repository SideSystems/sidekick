import { describe, expect, it } from "vitest";
import { parseSilencedUsers } from "./silencedUsers";

describe("parseSilencedUsers", () => {
  it("reads the list", () => {
    expect(parseSilencedUsers({ data: [{ id: 7, username: "Spammer", extra: 1 }] })).toEqual([{ id: 7, username: "Spammer" }]);
    expect(parseSilencedUsers({ data: [] })).toEqual([]);
  });

  it("rejects another shape", () => {
    expect(() => parseSilencedUsers({ users: [] })).toThrow();
    expect(() => parseSilencedUsers({ data: [{ id: "7", username: "x" }] })).toThrow();
  });
});
