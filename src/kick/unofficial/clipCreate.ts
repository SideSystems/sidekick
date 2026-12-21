/**
 * UNDOCUMENTED: making a clip of a live stream, as kick.com does. Three calls:
 * the channel's `/info` (the live stream's `vod_id`), `POST web.kick.com/api/v1/clips`
 * (Kick saves the last 3 minutes as a temporary clip to trim) and its `…/finalize`
 * (publishes the chosen range under a title). Ranges are in whole seconds.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

/** Kick's trimmer: the whole buffer is 3 minutes and a clip is 10–180 s. */
export const CLIP_SOURCE_MAX_S = 180;
export const CLIP_MIN_S = 10;
/** kick.com's own editor stops a title at 50 characters. */
export const CLIP_TITLE_MAX = 50;

export interface LiveVod {
  vodId: string;
}

export interface TempClip {
  id: string;
  /** HLS of the buffered stream to trim. */
  previewUrl: string;
  durationSeconds: number;
}

export interface CreatedClip {
  id: string;
  title: string;
  url: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number;
}

function safeUrl(value: string | null | undefined, hosts: readonly string[]): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`)) ? url.href : null;
  } catch {
    return null;
  }
}

const InfoSchema = z.object({ livestream: z.object({ vod_id: z.string().nullish() }).nullish() });

export function parseLiveVod(raw: unknown): LiveVod {
  const parsed = InfoSchema.safeParse(raw);
  const stream = parsed.success ? parsed.data.livestream : null;
  if (!stream?.vod_id) throw new KickError("invalid_response", t("This channel isn't live, so there's nothing to clip"));
  return { vodId: stream.vod_id };
}

/**
 * Kick cuts a clip out of the stream's ~4 s HLS segments without re-encoding, so it always keeps whole
 * segments: a 30 s selection becomes 8 segments, 33.3 s. The editor therefore snaps to segment edges.
 * `boundaries` are the cumulative edges in seconds: [0, d1, d1 + d2, …].
 */
export function segmentBoundaries(durations: readonly number[]): number[] {
  const edges = [0];
  for (const d of durations) if (d > 0) edges.push(edges[edges.length - 1]! + d);
  return edges;
}

/** Whole seconds are sent (see `insideSegments`), which can cost up to 2 s of the snapped length. */
const SNAPPED_MIN_S = CLIP_MIN_S + 2;

/**
 * The range between the segment edges nearest to `start` and `end`. When that breaks the 10–180 s limits,
 * the `adjust` side moves by whole segments until it fits.
 */
export function snapRange(
  boundaries: readonly number[],
  start: number,
  end: number,
  adjust: "start" | "end",
): { start: number; duration: number } {
  const last = boundaries.length - 1;
  const nearest = (t: number) => boundaries.reduce((best, edge, i) => (Math.abs(edge - t) < Math.abs(boundaries[best]! - t) ? i : best), 0);
  let from = nearest(start);
  let to = nearest(end);
  const length = () => boundaries[to]! - boundaries[from]!;
  const grow = (side: "start" | "end"): boolean => {
    if (side === "start" && from > 0) from--;
    else if (side === "end" && to < last) to++;
    else return false;
    return true;
  };
  // Too short: grow on the adjusted side first, then on the other one when that side is at the buffer's edge.
  while (length() < SNAPPED_MIN_S && (grow(adjust) || grow(adjust === "start" ? "end" : "start")));
  while (length() > CLIP_SOURCE_MAX_S && to - from > 1) {
    if (adjust === "start") from++;
    else to--;
  }
  return { start: boundaries[from]!, duration: length() };
}

/**
 * The range as Kick should get it. Kick wants whole seconds (its editor sends floor(start) and ceil(duration);
 * it answers 400 to 33.2), so the start and the end are pulled to the whole second just inside the first and
 * last segment, and the segments in between are kept. Segments are ~4 s, so there is always one.
 */
export function insideSegments(range: { start: number; duration: number }): { start: number; duration: number } {
  const start = Math.ceil(range.start + 0.01);
  const end = Math.floor(range.start + range.duration - 0.01);
  return { start, duration: end - start };
}

const TempClipSchema = z.object({
  data: z.object({ id: z.string().min(1).max(64), preview_url: z.string(), source_duration: z.number().nullish() }),
});

export function parseTempClip(raw: unknown): TempClip {
  const parsed = TempClipSchema.safeParse(raw);
  const previewUrl = parsed.success ? safeUrl(parsed.data.data.preview_url, ["stream.kick.com"]) : null;
  if (!parsed.success || !previewUrl) throw new KickError("invalid_response", t("Kick's clip preview came back in an unexpected format"));
  const seconds = parsed.data.data.source_duration || CLIP_SOURCE_MAX_S;
  return { id: parsed.data.data.id, previewUrl, durationSeconds: Math.min(CLIP_SOURCE_MAX_S, Math.max(0, seconds)) };
}

const CreatedSchema = z.object({
  data: z.object({
    id: z.string(),
    title: z.string().nullish(),
    duration: z.number().nullish(),
    playback_url: z.string().nullish(),
    thumbnail_url: z.string().nullish(),
  }),
});

export function parseCreatedClip(raw: unknown): CreatedClip {
  const parsed = CreatedSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Kick's answer to the new clip came back in an unexpected format"));
  const c = parsed.data.data;
  return {
    id: c.id,
    title: c.title?.trim() || "Clip",
    url: safeUrl(c.playback_url, ["clips.kick.com"]),
    thumbnailUrl: safeUrl(c.thumbnail_url, ["kick.com"]),
    durationSeconds: Math.max(0, Math.round(c.duration ?? 0)),
  };
}

/** The range to publish, clamped to Kick's limits and to what the temporary clip holds. */
export function clampRange(start: number, duration: number, total: number): { start: number; duration: number } {
  const length = Math.max(CLIP_MIN_S, Math.min(duration, CLIP_SOURCE_MAX_S, total));
  const from = Math.max(0, Math.min(start, total - length));
  return { start: from, duration: length };
}

export async function getLiveVod(slug: string): Promise<LiveVod> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/info`, query: [], body: null, auth: "auto" },
  });
  return parseLiveVod(raw);
}

/**
 * Where a temporary clip of a recording starts when the viewer is at `seconds`: kick.com asks for the 3 minutes from
 * 150 s before, so the moment sits 30 s before the buffer's end.
 */
export function bufferStart(seconds: number): number {
  return Math.max(0, Math.floor(seconds) - (CLIP_SOURCE_MAX_S - 30));
}

/**
 * Makes Kick save 3 minutes as a temporary clip: the last 3 minutes of the stream, or with `position` (whole seconds
 * into the recording, see `bufferStart`) the 3 minutes from there. Nothing is public until `finishClip`.
 */
export async function startClip(vodId: string, position?: number): Promise<TempClip> {
  const body = position === undefined ? { video_id: vodId } : { video_id: vodId, position };
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "POST", path: "/api/v1/clips", query: [], body, auth: "user" },
  });
  return parseTempClip(raw);
}

const ChannelIdSchema = z.object({ id: z.number() });
const WebVideosSchema = z.object({ data: z.array(z.object({ id: z.string(), start_time: z.string().nullish() }).passthrough()) });

/** Most a recording's start may differ between Kick's two video lists (they agree to the second). */
const SAME_RECORDING_MS = 60_000;

/**
 * The clip id of a past broadcast. The app lists recordings from Kick's older API (numeric ids), clips are made from the
 * newer one's ids, so the recording is matched by its start time.
 */
export function pickRecordingId(raw: unknown, startedAt: number): string {
  const parsed = WebVideosSchema.safeParse(raw);
  let best: { id: string; gap: number } | null = null;
  for (const video of parsed.success ? parsed.data.data : []) {
    const gap = Math.abs(Date.parse(video.start_time ?? "") - startedAt);
    if (gap <= SAME_RECORDING_MS && (!best || gap < best.gap)) best = { id: video.id, gap };
  }
  if (!best) throw new KickError("invalid_response", t("Kick doesn't offer clips of this recording"));
  return best.id;
}

export async function getRecordingVod(slug: string, startedAt: number): Promise<LiveVod> {
  const info = ChannelIdSchema.safeParse(
    await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/info`, query: [], body: null, auth: "auto" },
    }),
  );
  if (!info.success) throw new KickError("invalid_response", t("Kick doesn't offer clips of this recording"));
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/channels/${info.data.id}/videos`, query: [], body: null, auth: "auto" },
  });
  return { vodId: pickRecordingId(raw, startedAt) };
}

/** Publishes the range of the temporary clip. This makes the clip public. */
export async function finishClip(clipId: string, title: string, range: { start: number; duration: number }): Promise<CreatedClip> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "POST",
      path: `/api/v1/clips/${clipId}/finalize`,
      query: [],
      body: { title: title.trim().slice(0, CLIP_TITLE_MAX), trim_start: Math.floor(range.start), trim_duration: Math.ceil(range.duration) },
      auth: "user",
    },
  });
  return parseCreatedClip(raw);
}
