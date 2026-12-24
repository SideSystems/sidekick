import { describe, expect, it, vi } from "vitest";
import type { MediaEvent } from "@/features/player/mediaPlayer";
import { loadClipEdges, segmentDurations, smoothTime } from "./clipPreview";

const MEDIA = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.000,\n1.ts\n#EXTINF:3.5,live\n2.ts\n#EXT-X-ENDLIST\n";
const MASTER =
  '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1\n1080p/index.m3u8?x=1\n#EXT-X-STREAM-INF:BANDWIDTH=2\nlow.m3u8\n';

describe("segmentDurations", () => {
  it("lists the segments' lengths in order", () => {
    expect(segmentDurations(MEDIA)).toEqual([4, 3.5]);
    expect(segmentDurations(MASTER)).toEqual([]);
  });
});

describe("loadClipEdges", () => {
  const from = (files: Record<string, string>) =>
    vi.fn((url: string) => (files[url] ? Promise.resolve(files[url]) : Promise.reject(new Error(`no ${url}`))));

  it("follows the master's first variant", async () => {
    const get = from({ "https://stream.kick.com/x/m.m3u8": MASTER, "https://stream.kick.com/x/1080p/index.m3u8?x=1": MEDIA });
    await expect(loadClipEdges("https://stream.kick.com/x/m.m3u8", get)).resolves.toEqual([0, 4, 7.5]);
  });

  it("reads a playlist that has the segments itself", async () => {
    await expect(loadClipEdges("https://stream.kick.com/x.m3u8", from({ "https://stream.kick.com/x.m3u8": MEDIA }))).resolves.toEqual([
      0, 4, 7.5,
    ]);
  });

  it("rejects one without segments", async () => {
    await expect(
      loadClipEdges("https://stream.kick.com/x.m3u8", from({ "https://stream.kick.com/x.m3u8": "#EXTM3U\n" })),
    ).rejects.toThrow();
  });
});

describe("smoothTime", () => {
  const setup = () => {
    let ms = 1000;
    const heard = new Set<MediaEvent>();
    const media = {
      currentTime: 10,
      paused: false,
      playbackRate: 1,
      addEventListener: (e: MediaEvent) => void heard.add(e),
      removeEventListener: (e: MediaEvent) => void heard.delete(e),
    };
    const time = smoothTime(media, () => ms);
    return { media, time, heard, wait: (by: number) => (ms += by) };
  };

  it("runs on between two reports, but not far", () => {
    const { media, time, wait } = setup();
    wait(200);
    expect(time.read()).toBeCloseTo(10.2);
    wait(5000);
    expect(time.read()).toBeCloseTo(10.5);
    media.currentTime = 12;
    expect(time.read()).toBeCloseTo(12);
    media.playbackRate = 2;
    wait(100);
    expect(time.read()).toBeCloseTo(12.2);
  });

  it("stands still while paused, and goes on from there", () => {
    const { media, time, wait } = setup();
    media.paused = true;
    wait(300);
    expect(time.read()).toBe(10);
    media.paused = false;
    wait(100);
    expect(time.read()).toBeCloseTo(10.1);
  });

  it("lets go of the player", () => {
    const { time, heard } = setup();
    expect(heard.size).toBeGreaterThan(0);
    time.stop();
    expect(heard.size).toBe(0);
  });
});
