import { describe, expect, it } from "vitest";
import { bestVariantUrl, firstVariantUrl, parseSegments, positionForWall, stripEndList } from "./dvrPlaylist";

// Shape of Kick's recording of an ongoing broadcast (captured 2026-10-06).
const RECORDING = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:15
#EXT-X-PLAYLIST-TYPE:EVENT
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PROGRAM-DATE-TIME:2026-10-06T16:03:27.660Z
#EXTINF:12.500,
0.ts
#EXT-X-PROGRAM-DATE-TIME:2026-10-06T16:03:40.160Z
#EXTINF:12.500,
1.ts
#EXTINF:10.000,
2.ts
#EXT-X-ENDLIST
`;

describe("recording playlist", () => {
  it("drops the end marker so hls.js keeps refreshing it", () => {
    const stripped = stripEndList(RECORDING);
    expect(stripped).not.toContain("#EXT-X-ENDLIST");
    expect(stripped).toContain("2.ts");
  });

  it("lays out segments with their dates, continuing undated ones", () => {
    const segments = parseSegments(RECORDING);
    expect(segments.map((s) => s.start)).toEqual([0, 12.5, 25]);
    expect(segments[2]?.programDateTime).toBe(Date.parse("2026-10-06T16:03:52.660Z"));
  });

  it("maps a wall-clock time to a position", () => {
    const segments = parseSegments(RECORDING);
    expect(positionForWall(segments, Date.parse("2026-10-06T16:03:45.160Z"))).toBeCloseTo(17.5);
    // Before the start: the start; past the end: the end.
    expect(positionForWall(segments, Date.parse("2026-10-06T15:00:00Z"))).toBe(0);
    expect(positionForWall(segments, Date.parse("2026-10-06T17:00:00Z"))).toBe(35);
    expect(positionForWall([{ start: 0, duration: 2, programDateTime: null }], 0)).toBeNull();
  });

  it("resolves the first variant against the master URL", () => {
    const master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n1080p60/playlist.m3u8\n";
    expect(firstVariantUrl(master, "https://stream.kick.com/a/media/hls/master.m3u8")).toBe(
      "https://stream.kick.com/a/media/hls/1080p60/playlist.m3u8",
    );
  });
});

describe("bestVariantUrl", () => {
  const url = "https://stream.kick.com/a/media/hls/master.m3u8";

  it("takes the highest bitrate wherever it is listed, not the average one", () => {
    const master = `#EXTM3U
#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9000000,BANDWIDTH=3484660,RESOLUTION=1280x720
720p60/playlist.m3u8
#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=7698551,RESOLUTION=1920x1080
1080p60/playlist.m3u8
#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=230000,RESOLUTION=284x160
160p30/playlist.m3u8`;
    expect(bestVariantUrl(master, url)).toBe("https://stream.kick.com/a/media/hls/1080p60/playlist.m3u8");
  });

  it("finds nothing in a playlist without variants", () => {
    expect(bestVariantUrl("#EXTM3U\n#EXTINF:12.500,\n0.ts", url)).toBeNull();
  });
});
