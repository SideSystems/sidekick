import { describe, expect, it } from "vitest";
import {
  clipCursorBefore,
  kickClipId,
  parseClipPage,
  parseClipPageV1,
  parseKickDate,
  parsePlaybackSource,
  parseLiveRecording,
  parseRecordings,
  parseSingleClip,
  parseSingleClipV1,
  parseVideos,
  recordingAt,
  recordingThumbnail,
} from "./channelMedia";

// Shapes of kick.com/api/v2/channels/pixelfox/{videos,clips} on 2026-10-05, trimmed.
const vod = {
  id: 130101,
  session_title: "BOSS MAGE BOMBA",
  is_live: false,
  start_time: "2026-10-04 08:56:10",
  source: "https://stream.kick.com/3c81249a5ce0/ivs/v1/1/x/media/hls/master.m3u8",
  duration: 38897000,
  views: 0,
  thumbnail: { src: "https://images.kick.com/video_thumbnails/x/720.webp" },
  video: { views: 512 },
  categories: [{ name: "Valheim" }],
};

describe("parseClipPageV1", () => {
  // Shape of web.kick.com/api/v1/channels/2436560/clips on 2026-12-16, trimmed.
  const raw = {
    data: {
      clips: [
        {
          category: { id: 8, name: "Grand Theft Auto V (GTA)", slug: "grand-theft-auto-v" },
          channel: { id: 2436560, slug: "rivercat", username: "rivercat", profile_picture: "https://files.kick.com/images/user/1/p.webp" },
          created_at: "2026-12-16T00:36:53.442846Z",
          creator: { id: 1, slug: "2matys", username: "2matys" },
          duration: 15,
          id: "clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA",
          playback_url: "https://clips.kick.com/clips/dd/clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA/playlist.m3u8",
          thumbnail_url: "https://clips.kick.com/clips/dd/clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA/thumbnail.webp",
          title: "nice",
          views_count: 7,
        },
      ],
      cursor: "eyJpZCI6ImNsaXBfMSJ9",
    },
  };

  it("reads the newest-first list kick.com's clips tab shows", () => {
    const page = parseClipPageV1(raw);
    expect(page.nextCursor).toBe("eyJpZCI6ImNsaXBfMSJ9");
    expect(page.clips[0]).toMatchObject({ id: "clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA", views: 7, creator: "2matys", durationSeconds: 15 });
    expect(page.clips[0]?.sourceUrl).toContain("playlist.m3u8");
  });

  it("reads one clip from the v1 lookup that answers for a brand-new clip", () => {
    const clip = parseSingleClipV1({ data: raw.data.clips[0] });
    expect(clip).toMatchObject({ id: "clip_01M9Y4EJ1NWR8R1DB2TAZHRSWA", creator: "2matys", channel: "rivercat" });
    expect(parseSingleClipV1({ error: "x" })).toBeNull();
  });

  it("has no next page without a cursor", () => {
    expect(parseClipPageV1({ data: { clips: [] } }).nextCursor).toBeNull();
  });

  // mikeses on 2026-12-19: the v1 clip has started_at but no livestream_id; Kick's v2 lookup gave vod_starts_at 23890 for it.
  it("finds a v1 clip's recording and moment from its started_at", () => {
    const clip = parseSingleClipV1({ data: { ...raw.data.clips[0], started_at: "2026-12-13T18:31:08Z" } })!;
    expect(clip.startedAt).toBe(Date.parse("2026-12-13T18:31:08Z"));
    const videos = parseVideos([
      { ...vod, id: 144420335, start_time: "2026-12-18 11:16:09", duration: 26_910_000 },
      { ...vod, id: 143555907, start_time: "2026-12-13 11:53:00", duration: 30_000_000 },
    ]);
    const recording = recordingAt(videos, clip.startedAt!);
    expect(recording?.id).toBe(143555907);
    expect(Math.round((clip.startedAt! - recording!.startedAt!) / 1000)).toBe(23_888);
    expect(recordingAt(videos, Date.parse("2026-12-15T12:00:00Z"))).toBeUndefined();
  });
});

describe("parseVideos", () => {
  it("reads past broadcasts and skips the live one", () => {
    const videos = parseVideos([{ ...vod, id: 1, is_live: true }, vod]);
    expect(videos).toEqual([
      {
        id: 130101,
        title: "BOSS MAGE BOMBA",
        thumbnailUrl: "https://stream.kick.com/3c81249a5ce0/ivs/v1/1/x/media/thumbnails/thumb64.jpg",
        fallbackThumbnailUrl: vod.thumbnail.src,
        durationSeconds: 38897,
        startedAt: Date.UTC(2026, 9, 4, 8, 56, 10),
        views: 512,
        category: "Valheim",
        sourceUrl: vod.source,
        recordingId: null,
        subOnly: false,
      },
    ]);
  });

  it("marks videos the streamer made subscribers-only", () => {
    const videos = parseVideos([
      { ...vod, video: { views: 1, status: "sub_only" } },
      { ...vod, video: { views: 1, status: "subscriber_only" } },
      { ...vod, video: { views: 1, status: "public" } },
    ]);
    expect(videos.map((v) => v.subOnly)).toEqual([true, true, false]);
  });

  it("drops entries whose stream isn't on Kick's VOD host", () => {
    expect(parseVideos([{ ...vod, source: "https://evil.example/master.m3u8" }, { id: "x" }])).toEqual([]);
  });

  it("keeps a recording whose uuid is malformed, and takes a good one as its id", () => {
    const withUuid = (uuid: unknown, is_live = false) => [{ ...vod, is_live, video: { uuid } }];
    expect(parseVideos(withUuid(5))).toMatchObject([{ id: 130101, recordingId: null }]);
    expect(parseVideos(withUuid("01a22738"))).toMatchObject([{ id: 130101, recordingId: null }]);
    const uuid = "01a22738-16c8-7ef3-9d94-0f98123d7af6";
    expect(parseVideos(withUuid(uuid))).toMatchObject([{ recordingId: uuid }]);
    const cutOff = new Map([[parseKickDate(vod.start_time)!, { id: "01a22738", thumbnailUrl: null }]]);
    expect(parseVideos(withUuid(uuid), cutOff)).toMatchObject([{ recordingId: uuid }]);
    expect(parseLiveRecording(withUuid(5, true))).not.toBeNull();
  });

  // Since 2026-12-01 the v2 list has `source: ""`; web.kick.com/api/v1/channels/{id}/videos has the ids (trimmed).
  it("matches source-less entries to web.kick.com recordings by start time", () => {
    const recordings = parseRecordings({
      data: [
        {
          id: "01a22738-16c8-7ef3-9d94-0f98123d7af6",
          start_time: "2026-10-04T08:56:10Z",
          thumbnail: { src: "https://web.kick.com/api/v1/videos/01a22738/thumbnails/1.jpeg" },
        },
        { id: 5 },
      ],
    });
    const [video] = parseVideos(
      [
        { ...vod, source: "" },
        { ...vod, id: 2, source: "", start_time: "2026-10-05 08:56:10" },
      ],
      recordings,
    );
    expect(video).toMatchObject({
      id: 130101,
      sourceUrl: null,
      recordingId: "01a22738-16c8-7ef3-9d94-0f98123d7af6",
      thumbnailUrl: "https://web.kick.com/api/v1/videos/01a22738/thumbnails/1.jpeg",
    });
    expect(
      parseVideos(
        [
          { ...vod, source: "" },
          { ...vod, source: "" },
        ],
        recordings,
      ),
    ).toHaveLength(2);
    expect(parseVideos([{ ...vod, source: "" }])).toEqual([]);
  });
});

describe("parsePlaybackSource", () => {
  const folder = "https://stream.kick.com/3c81249a5ce0/ivs/v1/196233775518/ABo1nG5GypZM/2026/11/29/12/11/weoI3Awk3tLN";
  it("derives the recording's master playlist from dvr or thumbnail", () => {
    expect(parsePlaybackSource({ playback_url: { dvr: "", thumbnail: `${folder}/media/thumbnails/thumbnail-sheet-{index}.webp` } })).toBe(
      `${folder}/media/hls/master.m3u8`,
    );
    expect(parsePlaybackSource({ playback_url: { dvr: `${folder}/media/hls/byte-range-multivariant.m3u8` } })).toBe(
      `${folder}/media/hls/master.m3u8`,
    );
    expect(parsePlaybackSource({ playback_url: { dvr: "https://evil.example/a/media/x", thumbnail: "" } })).toBeNull();
    expect(parsePlaybackSource({})).toBeNull();
  });
  it("falls back to the signed vod manifest when dvr and thumbnail are empty", () => {
    const vod = "https://web.kick.com/api/v1/stream/manifest.m3u8?init=abc";
    expect(parsePlaybackSource({ playback_url: { dvr: "", thumbnail: "", vod } })).toBe(vod);
    expect(parsePlaybackSource({ playback_url: { dvr: "", thumbnail: "", vod: "https://evil.example/manifest.m3u8" } })).toBeNull();
  });
});

describe("recordingThumbnail", () => {
  const source = "https://stream.kick.com/a/media/hls/master.m3u8";
  it("picks a frame about 10% in, within the recording", () => {
    expect(recordingThumbnail(source, 6000)).toBe("https://stream.kick.com/a/media/thumbnails/thumb10.jpg");
    expect(recordingThumbnail(source, 90)).toBe("https://stream.kick.com/a/media/thumbnails/thumb0.jpg");
    expect(recordingThumbnail("https://stream.kick.com/a/other.m3u8", 6000)).toBeNull();
  });
});

describe("parseClipPage", () => {
  const clip = {
    id: "clip_01KFGF2Z",
    title: "average stream na kicku",
    clip_url: "https://clips.kick.com/clips/f2/clip_01KFGF2Z/playlist.m3u8",
    thumbnail_url: "https://clips.kick.com/clips/f2/clip_01KFGF2Z/thumbnail.webp",
    duration: 30,
    view_count: 3247,
    created_at: "2026-01-21T14:25:28.003604Z",
    creator: { username: "Stinky_Tanja" },
    category: { name: "Just Chatting" },
  };

  it("reads clips and the cursor", () => {
    const page = parseClipPage({ clips: [clip], nextCursor: '{"view":189,"id":"clip_01KS"}' });
    expect(page.nextCursor).toBe('{"view":189,"id":"clip_01KS"}');
    expect(page.clips[0]).toMatchObject({
      id: clip.id,
      views: 3247,
      durationSeconds: 30,
      creator: "Stinky_Tanja",
      category: "Just Chatting",
    });
  });

  it("ends paging without a cursor and skips foreign sources", () => {
    expect(parseClipPage({ clips: [{ ...clip, clip_url: "https://evil.example/a.m3u8", video_url: null }], nextCursor: "" })).toEqual({
      clips: [],
      nextCursor: null,
    });
  });
});

describe("clipCursorBefore", () => {
  it("puts the time in the ULID part of the clip id", () => {
    // 2026-07-01T00:00Z; a real clip from 2026-06-30 is clip_01KWD3D87Y…, just below it.
    expect(JSON.parse(clipCursorBefore(Date.UTC(2026, 6, 1)))).toEqual({ view: 0, id: "clip_01KWDFKD000000000000000000" });
  });
});

describe("parseKickDate", () => {
  it("treats zone-less dates as UTC", () => {
    expect(parseKickDate("2026-10-05 13:33:17")).toBe(Date.UTC(2026, 9, 5, 13, 33, 17));
    expect(parseKickDate("nonsense")).toBeNull();
  });
});

describe("clip links", () => {
  it("finds the clip id in Kick clip links", () => {
    expect(kickClipId("https://kick.com/rivercat/clips/clip_01M49ARG7SNWM0R8TB36E2S8SV")).toBe("clip_01M49ARG7SNWM0R8TB36E2S8SV");
    expect(kickClipId("https://www.kick.com/rivercat?clip=clip_01M49ARG7SNWM0R8TB36E2S8SV")).toBe("clip_01M49ARG7SNWM0R8TB36E2S8SV");
    expect(kickClipId("https://kick.com/rivercat")).toBeNull();
    expect(kickClipId("https://evil.com/rivercat/clips/clip_01M49ARG7SNWM0R8TB36E2S8SV")).toBeNull();
    expect(kickClipId("https://kick.com/rivercat/clips/clip_01M49/../x")).toBeNull();
  });

  // Shape of kick.com/api/v2/clips/{id} on 2026-10-06, trimmed.
  it("parses a single clip with its channel", () => {
    const clip = parseSingleClip({
      clip: {
        id: "clip_01M49ARG7SNWM0R8TB36E2S8SV",
        title: "rivercat owned /do",
        clip_url: "https://clips.kick.com/clips/53/clip_01M49ARG7SNWM0R8TB36E2S8SV/playlist.m3u8",
        thumbnail_url: "https://clips.kick.com/clips/53/clip_01M49ARG7SNWM0R8TB36E2S8SV/thumbnail.webp",
        duration: 63,
        view_count: 52,
        created_at: "2026-10-06T19:24:48.634904Z",
        creator: { username: "valterinoeu" },
        channel: { username: "rivercat" },
        category: { name: "Grand Theft Auto V (GTA)" },
      },
    });
    expect(clip).toMatchObject({ title: "rivercat owned /do", creator: "valterinoeu", channel: "rivercat", durationSeconds: 63 });
    expect(clip?.thumbnailUrl).toContain("clips.kick.com");
    expect(parseSingleClip({ clip: { id: "x", clip_url: "https://evil.com/a.m3u8" } })).toBeNull();
    expect(parseSingleClip(null)).toBeNull();
  });
});
