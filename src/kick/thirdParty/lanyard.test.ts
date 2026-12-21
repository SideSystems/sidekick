import { describe, expect, it } from "vitest";
import { parseNowPlaying, parsePresence } from "./lanyard";

const answer = (spotify: unknown, listening = true) => ({ success: true, data: { listening_to_spotify: listening, spotify } });
const song = {
  song: "The Wheel",
  artist: "Woody Jackson; Another One",
  album: "The Music of Red Dead Redemption 2 (Original Score)",
  album_art_url: "https://i.scdn.co/image/ab67616d0000b2733dae5c9cf336a67a5b490608",
  track_id: "4EiQlHg83Hf3Zi155STuCB",
  timestamps: { start: 1000, end: 234000 },
};

describe("parseNowPlaying", () => {
  it("reads the song, joins several artists and links the track", () => {
    expect(parseNowPlaying(answer(song))).toEqual({
      track: "The Wheel",
      artist: "Woody Jackson, Another One",
      album: "The Music of Red Dead Redemption 2 (Original Score)",
      artUrl: "https://i.scdn.co/image/ab67616d0000b2733dae5c9cf336a67a5b490608",
      url: "https://open.spotify.com/track/4EiQlHg83Hf3Zi155STuCB",
      startsAt: 1000,
      endsAt: 234000,
    });
  });

  it("is null when nothing is playing", () => {
    expect(parseNowPlaying(answer(null, false))).toBeNull();
    expect(parseNowPlaying(answer(song, false))).toBeNull();
    expect(parseNowPlaying({ success: false, error: { code: "user_not_monitored" } })).toBeNull();
    expect(parseNowPlaying("nonsense")).toBeNull();
  });

  it("drops a cover from another host and a track id that is not one", () => {
    const odd = parseNowPlaying(answer({ ...song, album_art_url: "https://evil.example/x.png", track_id: "../../x" }));
    expect(odd?.artUrl).toBeNull();
    expect(odd?.url).toBeNull();
  });

  it("refuses a song that ends before it starts", () => {
    expect(parseNowPlaying(answer({ ...song, timestamps: { start: 5000, end: 5000 } }))).toBeNull();
  });
});

describe("parsePresence", () => {
  const presence = (discord_status: string, activities: unknown[], listening = false) => ({
    success: true,
    data: { discord_status, activities, listening_to_spotify: listening, spotify: null },
  });
  it("is joined and visible when online", () => {
    expect(parsePresence(presence("online", []))).toEqual({ joined: true, visible: true, spotify: false });
  });
  it("is joined but not visible when offline with nothing going on", () => {
    expect(parsePresence(presence("offline", []))).toEqual({ joined: true, visible: false, spotify: false });
  });
  it("sees Spotify", () => {
    expect(parsePresence(presence("online", [{}], true)).spotify).toBe(true);
  });
  it("is not joined on Lanyard's error", () => {
    expect(parsePresence({ success: false, error: { code: "user_not_monitored" } }).joined).toBe(false);
  });
});
