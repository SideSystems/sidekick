/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug}/videos (recent broadcasts)
 * and /clips (paged). Both public. Since 2026-12-01 the videos list has an empty
 * `source`; it is looked up per recording (getRecordingSource). Playback is HLS from stream.kick.com (VODs)
 * and clips.kick.com (clips); only those hosts are accepted.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { KickError, toKickError } from "@/kick/errors";
import { t } from "@/i18n";
import { ulid } from "@/lib/ulid";
import { parseChannelKey } from "@/lib/channelKey";
import { getMedalClip, isMedalClipId } from "@/platforms/medal/media";
import { getTwitchChannelClips, getTwitchClip, getTwitchVideos, isTwitchClipId } from "@/platforms/twitch/media";

export interface ChannelVideo {
  /** The broadcast's id; stable, used in the app's URL. */
  id: number;
  title: string;
  /** A frame from the recording; the API's own thumbnail is usually the end screen. */
  thumbnailUrl: string | null;
  /** The API's thumbnail, if the recording's frame can't load. */
  fallbackThumbnailUrl: string | null;
  durationSeconds: number;
  /** ms since epoch. */
  startedAt: number | null;
  views: number;
  category: string | null;
  /** The recording's HLS; null when Kick's list leaves it out and `recordingId` must be looked up (getRecordingSource). */
  sourceUrl: string | null;
  /** The recording's id on web.kick.com (UUID), what /api/v1/stream/{id}/playback and kick.com/{slug}/videos/{id} take. */
  recordingId: string | null;
  /** The streamer made it for subscribers only (kick.com's lock); playing it needs a sub. */
  subOnly: boolean;
}

export interface ChannelClip {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  views: number;
  createdAt: number | null;
  creator: string | null;
  /** The creator's picture, when the site says and they have no channel here to look it up by (Medal). */
  creatorAvatarUrl?: string | null;
  category: string | null;
  sourceUrl: string;
  /** The clipped channel's name, when Kick says (single-clip lookups do). */
  channel?: string | null;
  /** The clipped channel's key, when the platform says (Twitch clips, Kick's lists across channels); else derived from `channel`. */
  channelKey?: string;
  /** The clipped channel's picture, when a list across channels gives it. */
  channelAvatarUrl?: string | null;
  /** The broadcast it was clipped from; the app's video URL takes it. */
  livestreamId?: string | null;
  /** Seconds into that broadcast's recording; only single-clip lookups say (lists give 0). */
  vodOffset?: number | null;
  /**
   * When the clip's first frame went out (ms), as Kick's web.kick.com lists give it. Unlike `livestreamId`, which only the v2 index has
   * (an hour or more behind for new clips), it finds the broadcast and the moment at once: recording start ≤ startedAt ≤ its end.
   */
  startedAt?: number | null;
}

export type ClipSort = "view" | "date";

export interface ClipPage {
  clips: ChannelClip[];
  nextCursor: string | null;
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

const IMAGE_HOSTS = ["kick.com"] as const;

/** IVS recordings store a thumbnail per minute next to the HLS folder. */
const RECORDING_THUMB_INTERVAL_S = 60;
const RECORDING_HLS_SUFFIX = "/media/hls/master.m3u8";

/** A frame ~10% into the recording, past intros and "starting soon" screens. */
export function recordingThumbnail(sourceUrl: string, durationSeconds: number): string | null {
  if (!sourceUrl.endsWith(RECORDING_HLS_SUFFIX)) return null;
  const last = Math.max(0, Math.floor(durationSeconds / RECORDING_THUMB_INTERVAL_S) - 1);
  const index = Math.min(last, Math.floor((durationSeconds * 0.1) / RECORDING_THUMB_INTERVAL_S));
  return `${sourceUrl.slice(0, -RECORDING_HLS_SUFFIX.length)}/media/thumbnails/thumb${index}.jpg`;
}

/** Seek previews of a recording: sheets of `columns`×`rows` tiles, one tile every `intervalSecs`. */
export interface Storyboard {
  intervalSecs: number;
  count: number;
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  sheets: string[];
}

const StoryboardSchema = z.object({
  count: z.number().int().positive(),
  interval_secs: z.number().positive(),
  renditions: z.array(
    z.object({
      columns: z.number().int().positive(),
      rows: z.number().int().positive(),
      sheets: z.array(z.string()),
      tile: z.object({ width: z.number().positive(), height: z.number().positive() }),
    }),
  ),
});

/** The sharpest rendition whose sheets all sit on Kick's hosts; null when there is none. */
export function parseStoryboard(raw: unknown): Storyboard | null {
  const parsed = StoryboardSchema.safeParse(raw);
  if (!parsed.success) return null;
  const best = parsed.data.renditions
    .map((r) => ({ ...r, sheets: r.sheets.map((s) => safeUrl(s, IMAGE_HOSTS)) }))
    .filter((r): r is typeof r & { sheets: string[] } => r.sheets.length > 0 && r.sheets.every((s) => s !== null))
    .sort((a, b) => b.tile.height - a.tile.height)[0];
  if (!best) return null;
  return {
    intervalSecs: parsed.data.interval_secs,
    count: parsed.data.count,
    columns: best.columns,
    rows: best.rows,
    tileWidth: best.tile.width,
    tileHeight: best.tile.height,
    sheets: best.sheets,
  };
}

/** Which sheet holds the tile for `time` (seconds), and the tile's column and row in it. */
export function storyboardTile(board: Storyboard, time: number): { sheet: string; column: number; row: number } | null {
  const index = Math.min(board.count - 1, Math.max(0, Math.floor(time / board.intervalSecs)));
  const perSheet = board.columns * board.rows;
  const sheet = board.sheets[Math.floor(index / perSheet)];
  if (!sheet) return null;
  const within = index % perSheet;
  return { sheet, column: within % board.columns, row: Math.floor(within / board.columns) };
}

/** UNDOCUMENTED: web.kick.com/api/v1/videos/{id}/storyboards — kick.com's seek previews, a tile every 10 s. */
export async function getStoryboard(recordingId: string): Promise<Storyboard | null> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: `/api/v1/videos/${recordingId}/storyboards`,
      query: [["interval_secs", "10"]],
      body: null,
      auth: "auto",
    },
  });
  return parseStoryboard(raw);
}

/** Kick's video dates are UTC without a zone ("2026-10-05 13:33:17"). */
export function parseKickDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** A recording as web.kick.com/api/v1/channels/{id}/videos lists it, keyed by its start (ms) to match the v2 list. */
export interface Recording {
  id: string;
  thumbnailUrl: string | null;
}

const RecordingSchema = z.object({
  id: z.string(),
  start_time: z.string().nullish(),
  thumbnail: z.object({ src: z.string().nullish() }).nullish(),
});

export function parseRecordings(raw: unknown): Map<number, Recording> {
  const list = z.object({ data: z.array(z.unknown()) }).safeParse(raw);
  const recordings = new Map<number, Recording>();
  for (const item of list.success ? list.data.data : []) {
    const r = RecordingSchema.safeParse(item).data;
    const start = r ? parseKickDate(r.start_time) : null;
    if (!r || start === null) continue;
    recordings.set(start, { id: r.id, thumbnailUrl: safeUrl(r.thumbnail?.src, IMAGE_HOSTS) });
  }
  return recordings;
}

const PlaybackSchema = z.object({
  playback_url: z.object({ dvr: z.string().nullish(), thumbnail: z.string().nullish(), vod: z.string().nullish() }),
});

/**
 * The recording's master playlist from a /stream/{id}/playback reply. Its `dvr` and `thumbnail` point into the
 * IVS recording folder, which still serves media/hls/master.m3u8 untokenized (2026-12-01). Some recordings come
 * with both empty (2026-12-07); then `vod` is the only source: web.kick.com's manifest, signed for about an hour.
 */
export function parsePlaybackSource(raw: unknown): string | null {
  const parsed = PlaybackSchema.safeParse(raw);
  if (!parsed.success) return null;
  for (const url of [parsed.data.playback_url.dvr, parsed.data.playback_url.thumbnail]) {
    const media = url?.indexOf("/media/") ?? -1;
    const source = media > 0 ? safeUrl(`${url!.slice(0, media)}${RECORDING_HLS_SUFFIX}`, ["stream.kick.com"]) : null;
    if (source) return source;
  }
  return safeUrl(parsed.data.playback_url.vod, ["web.kick.com"]);
}

const VideoSchema = z.object({
  id: z.number(),
  channel_id: z.number().nullish(),
  session_title: z.string().nullish(),
  is_live: z.boolean().nullish(),
  start_time: z.string().nullish(),
  created_at: z.string().nullish(),
  source: z.string().nullish(),
  duration: z.number().nullish(),
  views: z.number().nullish(),
  thumbnail: z.object({ src: z.string().nullish() }).nullish(),
  video: z.object({ uuid: z.string().nullish().catch(null), views: z.number().nullish(), status: z.string().nullish() }).nullish(),
  categories: z.array(z.object({ name: z.string() })).nullish(),
});

/**
 * Past broadcasts only (the live one is the stream itself). Malformed entries are skipped, and so are
 * entries with neither a source nor a matching web.kick.com recording.
 */
export function parseVideos(raw: unknown, recordings: Map<number, Recording> = new Map()): ChannelVideo[] {
  if (!Array.isArray(raw)) throw new KickError("invalid_response", t("Videos returned an unexpected shape"));
  return raw.flatMap((item) => {
    const parsed = VideoSchema.safeParse(item);
    if (!parsed.success || parsed.data.is_live) return [];
    const v = parsed.data;
    const sourceUrl = safeUrl(v.source, ["stream.kick.com"]);
    const startedAt = parseKickDate(v.start_time ?? v.created_at);
    const recording = startedAt === null ? undefined : recordings.get(startedAt);
    if (!sourceUrl && !recording) return [];
    const durationSeconds = Math.max(0, Math.round((v.duration ?? 0) / 1000));
    const apiThumbnail = safeUrl(v.thumbnail?.src, IMAGE_HOSTS);
    return [
      {
        id: v.id,
        title: v.session_title?.trim() || t("Untitled broadcast"),
        thumbnailUrl: (sourceUrl && recordingThumbnail(sourceUrl, durationSeconds)) || recording?.thumbnailUrl || apiThumbnail,
        fallbackThumbnailUrl: apiThumbnail,
        durationSeconds,
        startedAt,
        views: Math.max(v.views ?? 0, v.video?.views ?? 0),
        category: v.categories?.[0]?.name ?? null,
        sourceUrl,
        recordingId: recording?.id ?? v.video?.uuid ?? null,
        // kick.com's own check reads both spellings.
        subOnly: v.video?.status === "sub_only" || v.video?.status === "subscriber_only",
      },
    ];
  });
}

export interface LiveRecording {
  /** HLS of the broadcast so far; it grows while live (rewind source). */
  sourceUrl: string;
  /** ms since epoch. */
  startedAt: number | null;
}

/** The ongoing broadcast as Kick lists it: its source, or the recording id to look the source up by. */
export function parseLiveRecording(
  raw: unknown,
  recordings: Map<number, Recording> = new Map(),
): { sourceUrl: string | null; recordingId: string | null; startedAt: number | null } | null {
  if (!Array.isArray(raw)) throw new KickError("invalid_response", t("Videos returned an unexpected shape"));
  for (const item of raw) {
    const parsed = VideoSchema.safeParse(item);
    if (!parsed.success || !parsed.data.is_live) continue;
    const sourceUrl = safeUrl(parsed.data.source, ["stream.kick.com"]);
    const startedAt = parseKickDate(parsed.data.start_time ?? parsed.data.created_at);
    const recordingId = (startedAt === null ? undefined : recordings.get(startedAt))?.id ?? null;
    if (sourceUrl || recordingId) return { sourceUrl, recordingId, startedAt };
  }
  return null;
}

const ClipSchema = z.object({
  id: z.string(),
  title: z.string().nullish(),
  clip_url: z.string().nullish(),
  video_url: z.string().nullish(),
  // web.kick.com/api/v1: an HLS playlist and `views_count`.
  playback_url: z.string().nullish(),
  views_count: z.number().nullish(),
  thumbnail_url: z.string().nullish(),
  duration: z.number().nullish(),
  views: z.number().nullish(),
  view_count: z.number().nullish(),
  created_at: z.string().nullish(),
  creator: z.object({ username: z.string() }).nullish(),
  category: z.object({ name: z.string() }).nullish(),
  channel: z.object({ username: z.string(), slug: z.string().nullish(), profile_picture: z.string().nullish() }).nullish(),
  livestream_id: z.union([z.string(), z.number()]).nullish(),
  vod_starts_at: z.number().nullish(),
  started_at: z.string().nullish(),
});

const ClipPageSchema = z.object({ clips: z.array(z.unknown()), nextCursor: z.string().nullish() });
const ClipPageV1Schema = z.object({ data: z.object({ clips: z.array(z.unknown()), cursor: z.string().nullish() }) });

/** One clip; null if malformed or its video isn't on Kick's clip host. */
function parseClip(item: unknown): ChannelClip | null {
  const parsed = ClipSchema.safeParse(item);
  if (!parsed.success) return null;
  const c = parsed.data;
  const sourceUrl = safeUrl(c.clip_url ?? c.video_url ?? c.playback_url, ["clips.kick.com"]);
  if (!sourceUrl) return null;
  return {
    id: c.id,
    title: c.title?.trim() || t("Untitled clip"),
    thumbnailUrl: safeUrl(c.thumbnail_url, [...IMAGE_HOSTS]),
    durationSeconds: Math.max(0, Math.round(c.duration ?? 0)),
    views: c.view_count ?? c.views ?? c.views_count ?? 0,
    createdAt: parseKickDate(c.created_at),
    creator: c.creator?.username ?? null,
    category: c.category?.name ?? null,
    sourceUrl,
    channel: c.channel?.username ?? null,
    ...(c.channel?.slug && { channelKey: c.channel.slug.toLowerCase() }),
    ...(c.channel?.profile_picture !== undefined && { channelAvatarUrl: safeUrl(c.channel.profile_picture, [...IMAGE_HOSTS]) }),
    livestreamId: c.livestream_id == null ? null : String(c.livestream_id),
    vodOffset: c.vod_starts_at || null,
    startedAt: parseKickDate(c.started_at),
  };
}

export function parseClipPage(raw: unknown): ClipPage {
  const page = ClipPageSchema.safeParse(raw);
  if (!page.success) throw new KickError("invalid_response", t("Clips returned an unexpected shape"));
  const clips = page.data.clips.flatMap((item) => parseClip(item) ?? []);
  return { clips, nextCursor: page.data.nextCursor || null };
}

/** A page of web.kick.com/api/v1/channels/{id}/clips: `{ data: { clips, cursor } }`. */
export function parseClipPageV1(raw: unknown): ClipPage {
  const page = ClipPageV1Schema.safeParse(raw);
  if (!page.success) throw new KickError("invalid_response", t("Clips returned an unexpected shape"));
  const clips = page.data.data.clips.flatMap((item) => parseClip(item) ?? []);
  return { clips, nextCursor: page.data.data.cursor || null };
}

/**
 * A Kick channel's clips, newest first, as kick.com's clips tab lists them (UNDOCUMENTED: web.kick.com/api/v1/channels/{id}/clips).
 * The v2 list (`getChannelClips`) is a different index that can be an hour or more behind. Its cursor is not interchangeable.
 */
export async function getChannelClipsNewest(channelId: number, cursor: string | null): Promise<ClipPage> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: `/api/v1/channels/${channelId}/clips`,
      query: cursor ? [["cursor", cursor]] : [],
      body: null,
      auth: "auto",
    },
  });
  return parseClipPageV1(raw);
}

/** `{ clip: {...} }` from /api/v2/clips/{id}. */
export function parseSingleClip(raw: unknown): ChannelClip | null {
  const wrapped = z.object({ clip: z.unknown() }).safeParse(raw);
  return wrapped.success ? parseClip(wrapped.data.clip) : null;
}

/** `{ data: {...} }` from web.kick.com/api/v1/clips/{id}. */
export function parseSingleClipV1(raw: unknown): ChannelClip | null {
  const wrapped = z.object({ data: z.unknown() }).safeParse(raw);
  return wrapped.success ? parseClip(wrapped.data.data) : null;
}

/**
 * UNDOCUMENTED: kick.com/api/v2/clips/{id} — one clip, public (it also says which broadcast and moment it is from). A Twitch clip's id
 * (`twitch:<slug>`) is looked up on Twitch, a Medal one's (`medal:<id>`) on Medal. A clip made a moment ago makes the v2 lookup answer 500 (or 404) for a while, so then
 * web.kick.com/api/v1/clips/{id} answers, the one kick.com's own clip page asks.
 */
export async function getClip(id: string): Promise<ChannelClip | null> {
  if (isTwitchClipId(id)) return getTwitchClip(id);
  if (isMedalClipId(id)) return getMedalClip(id);
  try {
    const raw = await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v2/clips/${id}`, query: [], body: null, auth: "auto" },
    });
    return parseSingleClip(raw);
  } catch (error) {
    const kick = toKickError(error);
    if (kick.kind !== "http" || !(kick.status === 404 || (kick.status ?? 0) >= 500)) throw error;
    const raw = await call<unknown>("kick_request", {
      request: { api: "webapp", method: "GET", path: `/api/v1/clips/${id}`, query: [], body: null, auth: "auto" },
    });
    return parseSingleClipV1(raw);
  }
}

const CLIP_ID = /^clip_[A-Za-z0-9]{10,40}$/;

/**
 * The clip id of a Kick clip link: kick.com/{channel}/clips/{id} or
 * kick.com/{channel}?clip={id}. Null for anything else.
 */
export function kickClipId(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.hostname !== "kick.com" && url.hostname !== "www.kick.com") return null;
  const [, , section, id] = url.pathname.split("/");
  const candidate = section === "clips" ? id : url.searchParams.get("clip");
  return candidate && CLIP_ID.test(candidate) ? candidate : null;
}

function listVideos(slug: string): Promise<unknown> {
  return call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/videos`, query: [], body: null, auth: "auto" },
  });
}

const ListedSchema = z.object({ channel_id: z.number(), source: z.string().nullish() });

/** web.kick.com's recordings of the channel, fetched only when the v2 list lacks sources (it has since 2026-12-01). */
async function recordingsFor(raw: unknown): Promise<Map<number, Recording>> {
  const listed = Array.isArray(raw) ? raw.flatMap((item) => ListedSchema.safeParse(item).data ?? []) : [];
  const channelId = listed[0]?.channel_id;
  if (channelId === undefined || listed.every((v) => v.source)) return new Map();
  return parseRecordings(
    await call<unknown>("kick_request", {
      request: { api: "webapp", method: "GET", path: `/api/v1/channels/${channelId}/videos`, query: [], body: null, auth: "auto" },
    }),
  );
}

/** The past videos and the live recording come from the same two lists: asked once for both, and reused briefly. */
const LIST_REUSE_MS = 20_000;
const LISTED_CAP = 16;
const listed = new Map<string, { at: number; lists: Promise<{ raw: unknown; recordings: Map<number, Recording> }> }>();

function listWithRecordings(slug: string): Promise<{ raw: unknown; recordings: Map<number, Recording> }> {
  const now = Date.now();
  const hit = listed.get(slug);
  if (hit && now - hit.at < LIST_REUSE_MS) return hit.lists;
  if (listed.size >= LISTED_CAP) {
    for (const [key, entry] of listed) {
      if (now - entry.at >= LIST_REUSE_MS) listed.delete(key);
    }
    if (listed.size >= LISTED_CAP) {
      const oldest = listed.keys().next().value;
      if (oldest !== undefined) listed.delete(oldest);
    }
  }
  const lists = (async () => {
    const raw = await listVideos(slug);
    return { raw, recordings: await recordingsFor(raw) };
  })();
  listed.set(slug, { at: now, lists });
  const evict = () => {
    if (listed.get(slug)?.lists === lists) listed.delete(slug);
  };
  // Expire after reuse window so large raw video-list JSON payloads aren't retained across channel switches.
  lists.then(() => setTimeout(evict, LIST_REUSE_MS), evict);
  return lists;
}

/** UNDOCUMENTED: web.kick.com POST /api/v1/stream/{id}/playback — what kick.com's player asks before playing a recording. */
export async function getRecordingSource(recordingId: string): Promise<string | null> {
  let raw: unknown;
  try {
    raw = await call<unknown>("kick_request", {
      request: {
        api: "webapp",
        method: "POST",
        path: `/api/v1/stream/${recordingId}/playback`,
        query: [],
        body: { video_player: { player: { player_name: "web" } }, video_session: {}, user_session: {} },
        auth: "auto",
      },
    });
  } catch (error) {
    const kick = toKickError(error);
    if (kick.kind === "http" && kick.status === 403) {
      logInfo(`recording ${recordingId}: playback refused (403)`);
      return null;
    }
    throw error;
  }
  const source = parsePlaybackSource(raw);
  // Shape only, no URLs: they carry tokens. Tells a sub-only refusal from a recording that is gone.
  if (!source) {
    const urls = (raw as { playback_url?: Record<string, unknown> } | null)?.playback_url ?? {};
    logInfo(
      `recording ${recordingId}: playback gave no source (${Object.entries(urls)
        .map(([k, v]) => `${k}=${v ? "set" : "empty"}`)
        .join(", ")})`,
    );
  }
  return source;
}

/** The past broadcast that was on the air at `at` (ms): a clip's `startedAt` finds its recording before Kick indexes `livestreamId`. */
export function recordingAt(videos: readonly ChannelVideo[], at: number): ChannelVideo | undefined {
  // A minute of slack: the listed duration can end a moment before the last clip of a broadcast.
  return videos.find((v) => v.startedAt !== null && at >= v.startedAt && at <= v.startedAt + v.durationSeconds * 1000 + 60_000);
}

export async function getChannelVideos(slug: string): Promise<ChannelVideo[]> {
  const key = parseChannelKey(slug);
  if (key.platform === "twitch") return getTwitchVideos(key.slug);
  const { raw, recordings } = await listWithRecordings(slug);
  return parseVideos(raw, recordings);
}

export async function getLiveRecording(slug: string): Promise<LiveRecording | null> {
  const { raw, recordings } = await listWithRecordings(slug);
  const live = parseLiveRecording(raw, recordings);
  if (!live) return null;
  const sourceUrl = live.sourceUrl ?? (live.recordingId ? await getRecordingSource(live.recordingId) : null);
  return sourceUrl ? { sourceUrl, startedAt: live.startedAt } : null;
}

/**
 * A date-sorted clips cursor that starts just before `ms`. Kick's cursor is
 * `{view, id}` and clip ids are ULIDs, so the time part of the id is enough
 * to jump straight to any date (verified live 2026-12-02).
 */
export function clipCursorBefore(ms: number): string {
  return JSON.stringify({ view: 0, id: `clip_${ulid(ms).slice(0, 10)}${"0".repeat(16)}` });
}

/** Clips made in [from, to), newest first: starts at `to` and stops past `from`. */
export async function getChannelClipsBetween(slug: string, from: number, to: number, cursor: string | null): Promise<ClipPage> {
  const page = await getChannelClips(slug, "date", cursor ?? clipCursorBefore(to));
  const clips = page.clips.filter((c) => c.createdAt === null || c.createdAt >= from);
  const passed = page.clips.some((c) => c.createdAt !== null && c.createdAt < from);
  return { clips, nextCursor: passed ? null : page.nextCursor };
}

const DAY_MS = 86_400_000;

/**
 * Clips made in [from, to), oldest first. Kick only lists newest first, so this
 * walks forward a day at a time, loads each day whole and reverses it. The
 * cursor is the next day's start (ms).
 */
export async function getChannelClipsOldestFirst(slug: string, from: number, to: number, cursor: string | null): Promise<ClipPage> {
  let start = cursor ? Number(cursor) : from;
  const clips: ChannelClip[] = [];
  // Whole days until a page is as full as Kick's own (20).
  while (start < to && clips.length < 20) {
    const end = Math.min(start + DAY_MS, to);
    const day: ChannelClip[] = [];
    let page: string | null = null;
    do {
      const result: ClipPage = await getChannelClipsBetween(slug, start, end, page);
      day.push(...result.clips);
      page = result.nextCursor;
    } while (page);
    clips.push(...day.reverse());
    start = end;
  }
  return { clips, nextCursor: start < to ? String(start) : null };
}

export type ClipTime = "all" | "month" | "week" | "day";

/**
 * UNDOCUMENTED: kick.com/api/v2/clips — the most viewed clips of all of Kick in that last stretch, any language, paged. Public.
 * With `category` (its slug), kick.com/api/v2/categories/{slug}/clips: the same for one category.
 */
export async function getTopClips(time: ClipTime, cursor: string | null, category?: string): Promise<ClipPage> {
  const query: [string, string][] = [
    ["sort", "view"],
    ["time", time],
  ];
  if (cursor) query.push(["cursor", cursor]);
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "GET",
      path: category ? `/api/v2/categories/${encodeURIComponent(category)}/clips` : "/api/v2/clips",
      query,
      body: null,
      auth: "auto",
    },
  });
  return parseClipPage(raw);
}

/** `time` limits a Kick list to clips made in that last stretch; Twitch lists ignore it. */
export async function getChannelClips(slug: string, sort: ClipSort, cursor: string | null, time: ClipTime = "all"): Promise<ClipPage> {
  const key = parseChannelKey(slug);
  if (key.platform === "twitch") return getTwitchChannelClips(key.slug, sort, cursor);
  const query: [string, string][] = [
    ["sort", sort],
    ["time", time],
  ];
  if (cursor) query.push(["cursor", cursor]);
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/clips`, query, body: null, auth: "auto" },
  });
  return parseClipPage(raw);
}
