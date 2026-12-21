import { describe, expect, it } from "vitest";
import { channelHref, channelKey, isChannelKey, parseChannelKey } from "./channelKey";

describe("channel keys", () => {
  it("keeps Kick keys bare and prefixes Twitch", () => {
    expect(channelKey("kick", "XQC")).toBe("xqc");
    expect(channelKey("twitch", "XQC")).toBe("twitch:xqc");
    expect(channelKey("kick", "xqc")).not.toBe(channelKey("twitch", "xqc"));
  });

  it("parses keys back, a bare slug being Kick", () => {
    expect(parseChannelKey("xqc")).toEqual({ platform: "kick", slug: "xqc" });
    expect(parseChannelKey("twitch:xqc")).toEqual({ platform: "twitch", slug: "xqc" });
  });

  it("validates keys", () => {
    expect(isChannelKey("some-kick_slug")).toBe(true);
    expect(isChannelKey("twitch:matysek69")).toBe(true);
    expect(isChannelKey("twitch:a-b")).toBe(false);
    expect(isChannelKey("twitch:")).toBe(false);
    expect(isChannelKey("youtube:x")).toBe(false);
  });

  it("links each platform to its own page", () => {
    expect(channelHref("xqc")).toBe("/c/xqc");
    expect(channelHref("twitch:xqc")).toBe("/t/xqc");
  });
});
