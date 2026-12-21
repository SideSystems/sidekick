import { describe, expect, it } from "vitest";
import { declareRealTargetDuration, inlinePrefetchSegments } from "./prefetch";

// Shape of an IVS level playlist observed on 2026-10-05 (URLs shortened).
const IVS_PLAYLIST = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:6",
  "#EXT-X-MEDIA-SEQUENCE:6837",
  "#EXT-X-PROGRAM-DATE-TIME:2026-10-05T11:51:03.963Z",
  "#EXTINF:2.001,live",
  "https://x.hls.live-video.net/v1/segment/a.ts",
  "#EXT-X-PROGRAM-DATE-TIME:2026-10-05T11:51:05.964Z",
  "#EXTINF:2.002,live",
  "https://x.hls.live-video.net/v1/segment/b.ts",
  "#EXT-X-PREFETCH:https://x.hls.live-video.net/v1/segment/c.ts",
  "#EXT-X-PREFETCH:https://x.hls.live-video.net/v1/segment/d.ts",
  "",
].join("\n");

describe("inlinePrefetchSegments", () => {
  it("turns prefetch hints into regular segments using the last segment duration", () => {
    const lines = inlinePrefetchSegments(IVS_PLAYLIST).split("\n");
    expect(lines.filter((l) => l.startsWith("#EXT-X-PREFETCH"))).toHaveLength(0);
    expect(lines.slice(-5)).toEqual([
      "#EXTINF:2.002,live",
      "https://x.hls.live-video.net/v1/segment/c.ts",
      "#EXTINF:2.002,live",
      "https://x.hls.live-video.net/v1/segment/d.ts",
      "",
    ]);
  });

  it("leaves playlists without prefetch hints untouched", () => {
    const plain = "#EXTM3U\n#EXTINF:2.0,\nhttps://x/a.ts\n";
    expect(inlinePrefetchSegments(plain)).toBe(plain);
  });

  it("ignores prefetch hints when no segment duration is known", () => {
    const odd = "#EXTM3U\n#EXT-X-PREFETCH:https://x/c.ts\n";
    expect(inlinePrefetchSegments(odd)).toBe("#EXTM3U\n");
  });

  it("caps inlined prefetch segments when maxPrefetch is set (non-progressive Linux)", () => {
    const lines = inlinePrefetchSegments(IVS_PLAYLIST, 1).split("\n");
    expect(lines.filter((l) => l.startsWith("#EXT-X-PREFETCH"))).toHaveLength(0);
    expect(lines.slice(-4)).toEqual([
      "https://x.hls.live-video.net/v1/segment/b.ts",
      "#EXTINF:2.002,live",
      "https://x.hls.live-video.net/v1/segment/c.ts",
      "",
    ]);
  });
});

describe("declareRealTargetDuration", () => {
  it("lowers a declared duration the segments don't reach, rounded up as HLS requires", () => {
    expect(declareRealTargetDuration(IVS_PLAYLIST)).toContain("#EXT-X-TARGETDURATION:3\n");
    expect(declareRealTargetDuration("#EXT-X-TARGETDURATION:6\n#EXTINF:4.167,live\na.ts")).toContain("DURATION:5\n");
  });

  it("leaves a correct one and a playlist without segments alone", () => {
    for (const same of ["#EXT-X-TARGETDURATION:2\n#EXTINF:2.000,live\na.ts", "#EXTM3U\n#EXT-X-TARGETDURATION:6\n"]) {
      expect(declareRealTargetDuration(same)).toBe(same);
    }
  });
});
