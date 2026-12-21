import { describe, expect, it } from "vitest";
import {
  bufferStart,
  clampRange,
  insideSegments,
  pickRecordingId,
  parseCreatedClip,
  parseLiveVod,
  parseTempClip,
  segmentBoundaries,
  snapRange,
} from "./clipCreate";

describe("snapping to Kick's segments", () => {
  // 4.167, 4.167, 4.166 … like the previews: 43 segments ≈ 180 s.
  const edges = segmentBoundaries(Array.from({ length: 43 }, (_, i) => (i % 3 === 2 ? 4.166 : 4.167)));

  it("builds cumulative edges", () => {
    expect(edges[0]).toBe(0);
    expect(edges[3]).toBeCloseTo(12.5, 3);
    expect(edges).toHaveLength(44);
  });

  it("snaps both ends to the nearest edge", () => {
    const range = snapRange(edges, 37.1, 67.1, "end");
    expect(range.start).toBeCloseTo(edges[9]!, 5);
    expect(range.start + range.duration).toBeCloseTo(edges[16]!, 5);
  });

  it("grows a too short range on the adjusted side, then on the other", () => {
    expect(snapRange(edges, 100, 104, "start").duration).toBeGreaterThanOrEqual(10);
    const atEnd = snapRange(edges, edges[40]!, edges[43]!, "end");
    expect(atEnd.duration).toBeGreaterThanOrEqual(10);
    expect(atEnd.start + atEnd.duration).toBeCloseTo(edges[43]!, 5);
  });

  it("keeps a range inside its first and last segment for Kick", () => {
    // Segments 37.5–41.67 … 66.67–70.83: whole seconds 38 and 70 are inside the first and the last.
    expect(insideSegments({ start: 37.5, duration: 33.3 })).toEqual({ start: 38, duration: 32 });
    // Whatever the edges, Kick gets whole seconds and the range never grows past the segments.
    const odd = insideSegments({ start: 100.0004, duration: 33.2336 });
    expect(Number.isInteger(odd.start) && Number.isInteger(odd.duration)).toBe(true);
    expect(odd.start).toBeGreaterThan(100.0004);
    expect(odd.start + odd.duration).toBeLessThan(133.234);
  });
});

describe("clip creation payloads", () => {
  it("reads the live stream's vod id", () => {
    expect(parseLiveVod({ livestream: { vod_id: "01a1", session_title: "Hello" } })).toEqual({ vodId: "01a1" });
  });

  it("refuses a channel that isn't live", () => {
    expect(() => parseLiveVod({ livestream: null })).toThrow();
    expect(() => parseLiveVod({})).toThrow();
  });

  it("reads a temporary clip and only trusts Kick's stream host", () => {
    const url = "https://stream.kick.com/x/clip_1_intermediate-playlist.m3u8";
    expect(parseTempClip({ data: { id: "clip_1", preview_url: url, source_duration: 180 } })).toEqual({
      id: "clip_1",
      previewUrl: url,
      durationSeconds: 180,
    });
    expect(() => parseTempClip({ data: { id: "clip_1", preview_url: "https://evil.example/x.m3u8" } })).toThrow();
    expect(() => parseTempClip({ data: { preview_url: url } })).toThrow();
  });

  it("reads the published clip", () => {
    const clip = parseCreatedClip({
      data: {
        id: "clip_1",
        title: "test",
        duration: 30,
        playback_url: "https://clips.kick.com/a/playlist.m3u8",
        thumbnail_url: "https://clips.kick.com/a/t.webp",
      },
    });
    expect(clip).toMatchObject({ id: "clip_1", title: "test", durationSeconds: 30, url: "https://clips.kick.com/a/playlist.m3u8" });
    expect(parseCreatedClip({ data: { id: "c", playback_url: "https://evil.example/p.m3u8" } }).url).toBeNull();
  });

  it("keeps the range inside Kick's limits and the buffer", () => {
    expect(clampRange(150, 30, 180)).toEqual({ start: 150, duration: 30 });
    expect(clampRange(170, 30, 180)).toEqual({ start: 150, duration: 30 });
    expect(clampRange(0, 5, 180)).toEqual({ start: 0, duration: 10 });
    expect(clampRange(-4, 400, 180)).toEqual({ start: 0, duration: 180 });
    expect(clampRange(10, 60, 40)).toEqual({ start: 0, duration: 40 });
  });
});

describe("clips of recordings", () => {
  it("asks for the 3 minutes from 150 s before the moment watched", () => {
    expect(bufferStart(3600.7)).toBe(3450);
    expect(bufferStart(40)).toBe(0);
  });

  it("finds the recording by its start time", () => {
    const raw = {
      data: [
        { id: "01a1e3ad-9798-7a69-9e91-db28dc03baea", start_time: "2026-11-16T09:26:07Z" },
        { id: "01a1dc39-53f8-7a6d-9a47-80b450da6c52", start_time: "2026-11-15T09:42:58Z" },
      ],
    };
    expect(pickRecordingId(raw, Date.parse("2026-11-15T09:43:01Z"))).toBe("01a1dc39-53f8-7a6d-9a47-80b450da6c52");
    expect(() => pickRecordingId(raw, Date.parse("2026-11-14T09:43:01Z"))).toThrow();
    expect(() => pickRecordingId({ nope: 1 }, 0)).toThrow();
  });
});
