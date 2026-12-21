/**
 * UNDOCUMENTED: web.kick.com/api/v1/recommendations/livestreams|categories?lang_code=xx — what kick.com's home page recommends to the
 * signed-in user (website session; 403 without one), and /api/v1/livestreams/live-totals — how many streamers and viewers are live.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import type { StreamCard } from "@/kick/types";
import type { Category } from "./categories";
import { kickImage, LivestreamSchema, toCard } from "./featured";
import { t } from "@/i18n";

const get = (path: string, query: [string, string][], auth: "auto" | "user") =>
  call<unknown>("kick_request", { request: { api: "webapp", method: "GET", path, query, body: null, auth } });

const StreamsSchema = z.object({ data: z.array(LivestreamSchema) });

export async function getRecommendedLivestreams(language: string): Promise<StreamCard[]> {
  const parsed = StreamsSchema.safeParse(await get("/api/v1/recommendations/livestreams", [["lang_code", language]], "user"));
  if (!parsed.success) throw new KickError("invalid_response", t("Recommended streams returned an unexpected shape"));
  return parsed.data.data.map(toCard);
}

const CategoriesSchema = z.object({
  data: z.array(
    z.object({
      id: z.number(),
      slug: z.string(),
      name: z.string(),
      is_mature: z.boolean().nullish(),
      tags: z.array(z.string()).nullish(),
      thumbnail: z.object({ src: z.string().nullish() }).nullish(),
    }),
  ),
});

/** Kick gives no viewer counts here: they are 0 until the caller fills them in. */
export async function getRecommendedCategories(language: string): Promise<Category[]> {
  const parsed = CategoriesSchema.safeParse(await get("/api/v1/recommendations/categories", [["lang_code", language]], "user"));
  if (!parsed.success) throw new KickError("invalid_response", t("Recommended categories returned an unexpected shape"));
  return parsed.data.data.map((raw) => ({
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    viewers: 0,
    bannerUrl: kickImage(raw.thumbnail?.src),
    tags: raw.tags ?? [],
    parent: null,
    mature: raw.is_mature ?? false,
  }));
}

const SimilarSchema = z.object({
  data: z.object({
    channels: z.array(
      z.object({
        slug: z.string(),
        username: z.string().nullish(),
        profile_pic: z.string().nullish(),
        livestream: LivestreamSchema.omit({ channel: true }).nullish(),
      }),
    ),
  }),
});

/** Live channels like this one (kick.com's channel sidebar), as stream cards. Website session. */
export async function getSimilarChannels(channelId: number, language: string, limit: number): Promise<StreamCard[]> {
  const raw = await get(
    "/api/v1/recommendations/channels/similar",
    [
      ["lang_code", language],
      ["channel_ids", String(channelId)],
      ["limit", String(limit)],
    ],
    "user",
  );
  const parsed = SimilarSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Similar channels returned an unexpected shape"));
  return parsed.data.data.channels.flatMap((c) =>
    c.livestream ? [toCard({ ...c.livestream, channel: { slug: c.slug, username: c.username, profile_pic: c.profile_pic } })] : [],
  );
}

const TotalsSchema = z.object({ data: z.object({ total_streamers: z.number(), total_viewers: z.number() }) });

export async function getLiveTotals(): Promise<{ streamers: number; viewers: number }> {
  const parsed = TotalsSchema.safeParse(await get("/api/v1/livestreams/live-totals", [], "auto"));
  if (!parsed.success) throw new KickError("invalid_response", t("Live totals returned an unexpected shape"));
  return { streamers: parsed.data.data.total_streamers, viewers: parsed.data.data.total_viewers };
}
