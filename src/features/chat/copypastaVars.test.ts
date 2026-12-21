import { describe, expect, it } from "vitest";
import { expandCopypasta } from "./chatPrefs";

describe("expandCopypasta", () => {
  it("puts in the channel and the viewer, in any case", () => {
    expect(expandCopypasta("hi {channel}, {USER} here", { channel: "rivercat", user: "nightowl" })).toBe("hi rivercat, nightowl here");
  });

  it("leaves a variable as written when its value is not known", () => {
    expect(expandCopypasta("{channel} {user} {other}", { channel: null, user: "nightowl" })).toBe("{channel} nightowl {other}");
  });
});
