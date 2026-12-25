import { describe, expect, it } from "vitest";
import { downsample, peakOfPcm16, songLinks, toPcm16 } from "./shazam";

describe("toPcm16", () => {
  it("writes 16-bit little-endian samples, clipped to the range", () => {
    const bytes = toPcm16([new Float32Array([0, 1, -1]), new Float32Array([2, -2, 0.5])]);
    const view = new DataView(bytes.buffer);
    const samples = Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true));
    expect(samples).toEqual([0, 32767, -32767, 32767, -32767, 16384]);
  });
});

describe("downsample", () => {
  it("returns the input at equal rates", () => {
    expect(downsample(new Float32Array([1, 2, 3, 4]), 16_000, 16_000)).toEqual(new Float32Array([1, 2, 3, 4]));
  });
  it("averages the samples each output covers", () => {
    expect(downsample(new Float32Array([1, 3, 5, 7, 9, 11]), 48_000, 16_000)).toEqual(new Float32Array([3, 9]));
  });
  it("yields one second of samples from one second of audio", () => {
    expect(downsample(new Float32Array(44_100), 44_100, 16_000).length).toBe(16_000);
  });
});

describe("peakOfPcm16", () => {
  it("is the loudest sample", () => {
    expect(peakOfPcm16(toPcm16([new Float32Array([0.1, -0.4, 0.2])]))).toBeCloseTo(0.4);
    expect(peakOfPcm16(new Uint8Array())).toBe(0);
  });
});

describe("songLinks", () => {
  const song = { title: "Get Lucky", artist: "Daft Punk", url: null, cover: null, apple_music: null };

  it("searches Spotify and YouTube for the song, and Apple Music too when Shazam gave no link", () => {
    const [spotify, apple, youtube] = songLinks(song);
    expect(spotify?.url).toBe("https://open.spotify.com/search/Get%20Lucky%20Daft%20Punk");
    expect(apple?.url).toBe("https://music.apple.com/search?term=Get%20Lucky%20Daft%20Punk");
    expect(youtube?.url).toBe("https://www.youtube.com/results?search_query=Get%20Lucky%20Daft%20Punk");
  });

  it("uses the Apple Music link Shazam gave", () => {
    expect(songLinks({ ...song, apple_music: "https://music.apple.com/a" })[1]?.url).toBe("https://music.apple.com/a");
  });
});
