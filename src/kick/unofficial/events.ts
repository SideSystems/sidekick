/**
 * UNDOCUMENTED: web.kick.com/api/v1/events — Kick events (kick.com/events): a page per event (a GTA VI launch, an RP server, a
 * tournament) gathering the streamers taking part. Public, read-only:
 * - /events/browse?status=live|upcoming and ?collection=featured — the lists;
 * - /events/{slug} — one event;
 * - /events/{slug}/streams — its live streams, all at once;
 * - /events/{slug}/clips?sort_by=view_count&order=desc — its clips (first page).
 * Found in kick.com's bundles (2026-11-21); /events/{id}/participants needs a session and is not used.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError, toKickError } from "@/kick/errors";
import type { StreamCard } from "@/kick/types";
import type { ChannelClip } from "./channelMedia";
import { parseKickDate } from "./channelMedia";
import { kickImage } from "./featured";
import { t } from "@/i18n";

export type EventPhase = "live" | "pre" | "ended";

export interface KickEvent {
  id: string;
  slug: string;
  title: string;
  description: string;
  phase: EventPhase;
  /** ms since epoch. */
  startsAt: number | null;
  endsAt: number | null;
  liveCount: number;
  views: number;
  category: { name: string; slug: string } | null;
  organiser: { name: string; slug: string; avatarUrl: string | null } | null;
  /** Square logo (64 px). */
  logoUrl: string | null;
  /** Portrait 3:4 key art. */
  posterUrl: string | null;
  /** 16:9 key art. */
  promoUrl: string | null;
  /** Wide, short strip (about 5:1). */
  bannerUrl: string | null;
  /** 4K backdrop for the event page. */
  backgroundUrl: string | null;
  /** "#rrggbb" the poster is tinted with, when Kick gives one. */
  accent: string | null;
}

const EventSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string().nullish(),
  description: z.string().nullish(),
  phase: z.string().nullish(),
  start_time: z.string().nullish(),
  end_time: z.string().nullish(),
  num_livestreams: z.number().nullish(),
  view_count: z.number().nullish(),
  is_draft: z.boolean().nullish(),
  category: z.object({ name: z.string(), slug: z.string() }).nullish(),
  organiser: z
    .object({
      channel: z.object({ slug: z.string() }).nullish(),
      user: z.object({ username: z.string().nullish(), profile_picture_url: z.string().nullish() }).nullish(),
    })
    .nullish(),
  assets: z
    .object({
      thumbnail: z.string().nullish(),
      promo_poster: z.string().nullish(),
      promo_banner: z.string().nullish(),
      banner: z.string().nullish(),
      background: z.string().nullish(),
    })
    .nullish(),
  palette: z.object({ accent_promo_poster: z.string().nullish() }).nullish(),
});

const HEX = /^#[0-9a-f]{6}$/i;

function toEvent(raw: z.infer<typeof EventSchema>): KickEvent {
  const phase: EventPhase = raw.phase === "live" || raw.phase === "pre" ? raw.phase : "ended";
  const organiser = raw.organiser?.channel?.slug
    ? {
        slug: raw.organiser.channel.slug,
        name: raw.organiser.user?.username ?? raw.organiser.channel.slug,
        avatarUrl: kickImage(raw.organiser.user?.profile_picture_url),
      }
    : null;
  const accent = raw.palette?.accent_promo_poster;
  return {
    id: raw.id,
    slug: raw.slug,
    title: raw.title?.trim() || raw.slug,
    description: raw.description?.trim() ?? "",
    phase,
    startsAt: parseKickDate(raw.start_time),
    endsAt: parseKickDate(raw.end_time),
    liveCount: raw.num_livestreams ?? 0,
    views: raw.view_count ?? 0,
    category: raw.category ?? null,
    organiser,
    logoUrl: kickImage(raw.assets?.thumbnail),
    posterUrl: kickImage(raw.assets?.promo_poster),
    promoUrl: kickImage(raw.assets?.promo_banner),
    bannerUrl: kickImage(raw.assets?.banner),
    backgroundUrl: kickImage(raw.assets?.background),
    accent: accent && HEX.test(accent) ? accent : null,
  };
}

const StreamSchema = z.object({
  channel: z.object({ slug: z.string() }),
  livestream: z.object({
    title: z.string().nullish(),
    view_count: z.number().nullish(),
    is_mature: z.boolean().nullish(),
    thumbnail: z.object({ src: z.string().nullish() }).nullish(),
  }),
  user: z.object({ username: z.string().nullish(), profile_picture_url: z.string().nullish() }).nullish(),
});

const ClipSchema = z.object({
  id: z.string(),
  title: z.string().nullish(),
  playback_url: z.string().nullish(),
  thumbnail_url: z.string().nullish(),
  duration: z.number().nullish(),
  views_count: z.number().nullish(),
  created_at: z.string().nullish(),
  channel: z.object({ username: z.string().nullish() }).nullish(),
});

async function get(path: string, query: [string, string][] = []): Promise<unknown> {
  return call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/events${path}`, query, body: null, auth: "auto" },
  });
}

/** Items of `data[key]` that parse; the malformed ones are dropped, a wrong outer shape throws. */
function items<T extends z.ZodTypeAny>(raw: unknown, key: string, schema: T): z.infer<T>[] {
  const outer = z.object({ data: z.object({ [key]: z.array(z.unknown()) }) }).safeParse(raw);
  if (!outer.success) throw new KickError("invalid_response", t("Events returned an unexpected shape"));
  return (outer.data.data[key] as unknown[]).flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data as z.infer<T>] : [];
  });
}

export async function browseEvents(list: "live" | "upcoming" | "featured"): Promise<KickEvent[]> {
  const raw = await get("/browse", [list === "featured" ? ["collection", "featured"] : ["status", list]]);
  return items(raw, "events", EventSchema)
    .filter((e) => !e.is_draft)
    .map(toEvent);
}

/** UNDOCUMENTED: web.kick.com/api/v1/channels/{id}/event — the event a channel takes part in, or null. */
export function parseChannelEvent(raw: unknown): KickEvent | null {
  const parsed = z.object({ data: EventSchema.nullable() }).safeParse(raw);
  return parsed.success && parsed.data.data && !parsed.data.data.is_draft ? toEvent(parsed.data.data) : null;
}

export async function getChannelEvent(channelId: number): Promise<KickEvent | null> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/channels/${channelId}/event`, query: [], body: null, auth: "auto" },
  });
  return parseChannelEvent(raw);
}

/** One event by slug; null when Kick has none by that name. */
export async function getEvent(slug: string): Promise<KickEvent | null> {
  try {
    const raw = await get(`/${encodeURIComponent(slug)}`);
    const parsed = z.object({ data: EventSchema.nullable() }).safeParse(raw);
    if (!parsed.success) throw new KickError("invalid_response", t("Events returned an unexpected shape"));
    return parsed.data.data ? toEvent(parsed.data.data) : null;
  } catch (error) {
    if (toKickError(error).status === 404) return null;
    throw error;
  }
}

/** The event's live streams, most watched first (the event's category stands in for theirs). */
export async function getEventStreams(event: KickEvent): Promise<StreamCard[]> {
  const raw = await get(`/${encodeURIComponent(event.slug)}/streams`);
  const category = event.category ? { id: 0, name: event.category.name, slug: event.category.slug } : null;
  return items(raw, "streams", StreamSchema)
    .map((s): StreamCard => ({
      slug: s.channel.slug,
      username: s.user?.username ?? s.channel.slug,
      avatarUrl: kickImage(s.user?.profile_picture_url),
      title: s.livestream.title ?? "",
      viewers: s.livestream.view_count ?? 0,
      startedAt: "",
      thumbnailUrl: kickImage(s.livestream.thumbnail?.src),
      category,
      mature: s.livestream.is_mature ?? false,
    }))
    .sort((a, b) => b.viewers - a.viewers);
}

function clipUrl(value: string | null | undefined): string | null {
  const url = kickImage(value);
  return url && new URL(url).hostname === "clips.kick.com" ? url : null;
}

/** The event's most viewed clips (Kick's first page). */
export async function getEventClips(slug: string): Promise<ChannelClip[]> {
  const raw = await get(`/${encodeURIComponent(slug)}/clips`, [
    ["sort_by", "view_count"],
    ["order", "desc"],
  ]);
  return items(raw, "clips", ClipSchema).flatMap((c): ChannelClip[] => {
    const sourceUrl = clipUrl(c.playback_url);
    if (!sourceUrl) return [];
    return [
      {
        id: c.id,
        title: c.title?.trim() || t("Untitled clip"),
        thumbnailUrl: kickImage(c.thumbnail_url),
        durationSeconds: Math.max(0, Math.round(c.duration ?? 0)),
        views: c.views_count ?? 0,
        createdAt: parseKickDate(c.created_at),
        creator: null,
        category: null,
        sourceUrl,
        channel: c.channel?.username ?? null,
      },
    ];
  });
}
