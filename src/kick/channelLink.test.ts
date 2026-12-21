import { describe, expect, it } from "vitest";
import { kickChannelSlug } from "./channelLink";

describe("kickChannelSlug", () => {
  it("reads a channel link", () => {
    expect(kickChannelSlug("https://kick.com/filipdeer")).toBe("filipdeer");
    expect(kickChannelSlug("https://www.kick.com/FilipDeer/")).toBe("filipdeer");
    expect(kickChannelSlug("https://kick.com/some_one-1?utm=x")).toBe("some_one-1");
  });

  it("leaves everything else alone", () => {
    expect(kickChannelSlug("https://kick.com/filipdeer/clips/clip_01M4E8CZVY0KPVKEZ0W9ZD1Y1P")).toBeNull();
    expect(kickChannelSlug("https://kick.com/filipdeer?clip=clip_1")).toBeNull();
    expect(kickChannelSlug("https://kick.com/filipdeer/videos")).toBeNull();
    expect(kickChannelSlug("https://kick.com/categories")).toBeNull();
    expect(kickChannelSlug("https://kick.com/")).toBeNull();
    expect(kickChannelSlug("https://kick.com.evil.com/filipdeer")).toBeNull();
    expect(kickChannelSlug("http://kick.com/filipdeer")).toBeNull();
    expect(kickChannelSlug("not a url")).toBeNull();
  });
});
