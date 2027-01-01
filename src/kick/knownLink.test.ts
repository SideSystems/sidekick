import { describe, expect, it } from "vitest";
import { hasPreview, knownLink } from "./knownLink";

describe("knownLink", () => {
  it("names YouTube videos, shorts, playlists and channels", () => {
    expect(knownLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toEqual({ platform: "youtube", label: "Video" });
    expect(knownLink("https://youtu.be/dQw4w9WgXcQ?si=abc")).toEqual({ platform: "youtube", label: "Video" });
    expect(knownLink("https://m.youtube.com/shorts/abcDEF123")).toEqual({ platform: "youtube", label: "Short" });
    expect(knownLink("https://www.youtube.com/playlist?list=PL12345")).toEqual({ platform: "youtube", label: "Playlist" });
    expect(knownLink("https://www.youtube.com/@MrBeast")).toEqual({ platform: "youtube", label: "@MrBeast" });
  });

  it("names Discord invites", () => {
    expect(knownLink("https://discord.gg/abcDEF12")).toEqual({ platform: "discord", label: "Server invite" });
    expect(knownLink("https://discord.com/invite/abcDEF12")).toEqual({ platform: "discord", label: "Server invite" });
    expect(knownLink("https://discord.com/channels/1/2")).toBeNull();
  });

  it("names Twitch channels, videos and clips", () => {
    expect(knownLink("https://www.twitch.tv/shroud")).toEqual({ platform: "twitch", label: "shroud" });
    expect(knownLink("https://www.twitch.tv/videos/123456789")).toEqual({ platform: "twitch", label: "Video" });
    expect(knownLink("https://clips.twitch.tv/FunnyClipSlug-abc123")).toEqual({ platform: "twitch", label: "Clip" });
    expect(knownLink("https://www.twitch.tv/shroud/clip/FunnyClipSlug-abc123")).toEqual({ platform: "twitch", label: "Clip" });
    expect(knownLink("https://www.twitch.tv/directory")).toBeNull();
  });

  it("names Spotify tracks, albums, playlists and more", () => {
    expect(knownLink("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc")).toEqual({ platform: "spotify", label: "Track" });
    expect(knownLink("https://open.spotify.com/intl-cz/album/4cOdK2wGLETKBW3PvgPWqT")).toEqual({ platform: "spotify", label: "Album" });
    expect(knownLink("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")).toEqual({ platform: "spotify", label: "Playlist" });
    expect(knownLink("https://open.spotify.com/show/4cOdK2wGLETKBW3PvgPWqT")).toEqual({ platform: "spotify", label: "Podcast" });
    expect(knownLink("https://open.spotify.com/user/21zf7mppm2jpvc4jahls7rnfa?si=8a1f14b43e124236")).toEqual({
      platform: "spotify",
      label: "Profile",
    });
    expect(knownLink("https://open.spotify.com/genre/pop")).toBeNull();
  });

  it("names SoundCloud tracks, playlists, share links and profiles", () => {
    const label = (path: string) => knownLink(`https://soundcloud.com/${path}`)?.label;
    expect(knownLink("https://m.soundcloud.com/forss/flickermood?si=abc")).toEqual({ platform: "soundcloud", label: "Track" });
    expect(knownLink("https://on.soundcloud.com/abcde")).toEqual({ platform: "soundcloud", label: "SoundCloud" });
    expect(label("forss/flickermood/s-AbC12")).toBe("Track");
    expect(label("forss/sets/soulhack")).toBe("Playlist");
    expect(label("forss/sets/soulhack/s-AbC12")).toBe("Playlist");
    expect(label("forss/sets/s-jazz")).toBe("Playlist");
    expect(label("forss/sets/s-jazz/s-AbC12")).toBe("Playlist");
    expect(label("forss")).toBe("@forss");
    expect(label("discover")).toBeUndefined();
    expect(label("forss/likes")).toBeUndefined();
    expect(label("forss/sets")).toBeUndefined();
    expect(label("search/sounds")).toBeUndefined();
  });

  it("names X profiles and posts", () => {
    expect(knownLink("https://x.com/jack")).toEqual({ platform: "x", label: "@jack" });
    expect(knownLink("https://twitter.com/jack/status/20")).toEqual({ platform: "x", label: "Post by @jack" });
    expect(knownLink("https://x.com/home")).toBeNull();
    expect(knownLink("https://x.com/jack/likes")).toBeNull();
  });

  it("names TikTok profiles and videos", () => {
    expect(knownLink("https://www.tiktok.com/@someone")).toEqual({ platform: "tiktok", label: "@someone" });
    expect(knownLink("https://www.tiktok.com/@someone/video/7123456789")).toEqual({ platform: "tiktok", label: "Video by @someone" });
  });

  it("names Instagram profiles, posts and reels", () => {
    expect(knownLink("https://www.instagram.com/rivercat2k/")).toEqual({ platform: "instagram", label: "@rivercat2k" });
    expect(knownLink("https://www.instagram.com/p/DAbC123/")).toEqual({ platform: "instagram", label: "Post" });
    expect(knownLink("https://www.instagram.com/reel/DAbC123/")).toEqual({ platform: "instagram", label: "Reel" });
  });

  it("leaves other links, look-alike hosts and plain http alone", () => {
    expect(knownLink("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(knownLink("https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(knownLink("https://notyoutu.be/dQw4w9WgXcQ")).toBeNull();
    expect(knownLink("http://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(knownLink("mailto:a@b.cz")).toBeNull();
  });

  it("has a title to read only for videos, tracks, invites and the like", () => {
    const preview = (link: string) => hasPreview(knownLink(link)!);
    expect(preview("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(preview("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")).toBe(true);
    expect(preview("https://discord.gg/abcDEF12")).toBe(true);
    expect(preview("https://www.tiktok.com/@someone/video/7123456789")).toBe(true);
    expect(preview("https://soundcloud.com/forss/flickermood")).toBe(true);
    expect(preview("https://soundcloud.com/forss")).toBe(false);
    expect(preview("https://www.youtube.com/@MrBeast")).toBe(false);
    expect(preview("https://www.tiktok.com/@someone")).toBe(false);
    expect(preview("https://x.com/jack")).toBe(false);
    expect(preview("https://www.twitch.tv/shroud")).toBe(false);
  });
});
