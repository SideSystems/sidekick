import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";

const call = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", () => ({ call }));
import { browseEvents, getEvent, getEventClips, getEventStreams } from "./events";

const EVENT = {
  id: "01a1e6f3-d07b-78ee-92d9-00940d64d184",
  slug: "gta-vi-launch",
  title: "GTA VI Launch",
  phase: "live",
  start_time: "2026-11-18T11:00:00Z",
  end_time: "2026-11-30T00:00:00Z",
  num_livestreams: 14,
  view_count: 86090,
  is_draft: false,
  category: { id: 13155, name: "Grand Theft Auto VI (GTA)", slug: "grand-theft-auto-vi" },
  organiser: { channel: { slug: "kick" }, user: { username: "KICK", profile_picture_url: "https://files.kick.com/k.webp" } },
  assets: { promo_poster: "https://content.kick.com/p.png", thumbnail: "https://evil.example/t.png" },
  palette: { accent_promo_poster: "#49271c" },
};

beforeEach(() => {
  call.mockReset();
});

describe("events", () => {
  it("reads an event, keeping only Kick's own images and a real colour", async () => {
    call.mockResolvedValue({ data: EVENT });
    const event = await getEvent("gta-vi-launch");
    expect(event).toMatchObject({ slug: "gta-vi-launch", phase: "live", liveCount: 14, accent: "#49271c", logoUrl: null });
    expect(event?.posterUrl).toBe("https://content.kick.com/p.png");
    expect(event?.organiser).toEqual({ slug: "kick", name: "KICK", avatarUrl: "https://files.kick.com/k.webp" });
    expect(event?.startsAt).toBe(Date.UTC(2026, 10, 18, 11));
  });

  it("turns Kick's 404 into no event", async () => {
    call.mockRejectedValue(new KickError("http", "not found", { status: 404 }));
    expect(await getEvent("nope")).toBeNull();
  });

  it("drops drafts and malformed items from a list, and asks for the right one", async () => {
    call.mockResolvedValue({ data: { events: [EVENT, { ...EVENT, id: "x", is_draft: true }, { nonsense: 1 }] } });
    expect((await browseEvents("featured")).map((e) => e.id)).toEqual([EVENT.id]);
    expect(call.mock.calls[0]?.[1].request.query).toEqual([["collection", "featured"]]);
  });

  it("sorts the streams by viewers and gives them the event's category", async () => {
    const stream = (slug: string, viewers: number) => ({
      channel: { slug },
      livestream: { title: slug, view_count: viewers, thumbnail: { src: "https://images.kick.com/a.webp" } },
      user: { username: slug.toUpperCase() },
    });
    call.mockResolvedValueOnce({ data: EVENT });
    const event = (await getEvent("gta-vi-launch"))!;
    call.mockResolvedValueOnce({ data: { streams: [stream("a", 5), stream("b", 50)] } });
    const streams = await getEventStreams(event);
    expect(streams.map((s) => s.slug)).toEqual(["b", "a"]);
    expect(streams[0]?.category?.name).toBe("Grand Theft Auto VI (GTA)");
  });

  it("keeps only clips played from Kick's clip host", async () => {
    const clip = (id: string, url: string) => ({
      id,
      title: id,
      playback_url: url,
      duration: 30,
      views_count: 7,
      channel: { username: "wtcN" },
    });
    call.mockResolvedValue({
      data: { clips: [clip("clip_a", "https://clips.kick.com/clips/a/playlist.m3u8"), clip("clip_b", "https://images.kick.com/b.m3u8")] },
    });
    const clips = await getEventClips("gta-vi-launch");
    expect(clips.map((c) => [c.id, c.views, c.channel])).toEqual([["clip_a", 7, "wtcN"]]);
  });
});
