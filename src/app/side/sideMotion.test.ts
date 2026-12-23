import { describe, expect, it } from "vitest";
import { keyOfPath } from "./sideMotion";

describe("keyOfPath", () => {
  it("reads the channel of a live page only", () => {
    expect(keyOfPath("/c/NightOwl")).toBe("nightowl");
    expect(keyOfPath("/t/NightOwl")).toBe("twitch:nightowl");
    expect(["/", "/multi", "/c/a/mod", "/c/a/videos/1"].map(keyOfPath)).toEqual([null, null, null, null]);
  });
});
