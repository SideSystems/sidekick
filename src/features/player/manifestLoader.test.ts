import { describe, expect, it } from "vitest";
import { isTwitchPlaylist } from "./manifestLoader";

describe("isTwitchPlaylist", () => {
  it("is true only for Twitch playlist hosts", () => {
    expect(isTwitchPlaylist("https://euc11.playlist.ttvnw.net/v1/playlist/abc.m3u8")).toBe(true);
    expect(isTwitchPlaylist("https://usher.ttvnw.net/api/channel/hls/x.m3u8")).toBe(true);
    expect(isTwitchPlaylist("https://abc.live-video.net/api/video/v1/x.m3u8")).toBe(false);
    expect(isTwitchPlaylist("not a url")).toBe(false);
  });
});
