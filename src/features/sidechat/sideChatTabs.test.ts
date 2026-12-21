import { describe, expect, it } from "vitest";
import { channelSlugFrom, tabsOf } from "./sideChatTabs";

describe("channelSlugFrom", () => {
  it("makes a slug of what was typed", () => {
    expect(channelSlugFrom("RiverCat")).toBe("rivercat");
    expect(channelSlugFrom("  @Some_Name ")).toBe("some-name");
  });

  it("refuses what cannot be a channel", () => {
    expect(channelSlugFrom("")).toBeNull();
    expect(channelSlugFrom("a b")).toBeNull();
    expect(channelSlugFrom("kick.com/rivercat")).toBeNull();
    expect(channelSlugFrom("x".repeat(41))).toBeNull();
  });
});

describe("tabsOf", () => {
  it("puts the streamer's own channel first and shows each channel once", () => {
    expect(tabsOf("nightowl", ["rivercat", "nightowl", "rivercat", "xqc"])).toEqual(["nightowl", "rivercat", "xqc"]);
  });
});
