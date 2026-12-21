import { z } from "zod";
import type { Channel } from "@/kick/types";
import { chunk, official, repeatParam } from "./request";

/** GET /public/v1/channels accepts at most 50 slugs per call. */
const MAX_SLUGS = 50;

const ChannelSchema = z.object({
  broadcaster_user_id: z.number(),
  slug: z.string(),
  channel_description: z.string().nullish(),
  stream_title: z.string().nullish(),
  active_subscribers_count: z.number().nullish(),
  canceled_subscribers_count: z.number().nullish(),
  category: z.object({ id: z.number(), name: z.string() }).nullish(),
  stream: z
    .object({
      is_live: z.boolean(),
      is_mature: z.boolean().nullish(),
      start_time: z.string().nullish(),
      viewer_count: z.number().nullish(),
    })
    .nullish(),
});

const ResponseSchema = z.object({ data: z.array(ChannelSchema) });

/** A cancelled sub keeps its access until the period ends, so it stays in the count. Zero reads as "not reported": some channels return it. */
function subscriberCount(raw: z.infer<typeof ChannelSchema>): number | null {
  if (raw.active_subscribers_count == null) return null;
  const total = raw.active_subscribers_count + (raw.canceled_subscribers_count ?? 0);
  return total > 0 ? total : null;
}

function toChannel(raw: z.infer<typeof ChannelSchema>): Channel {
  const stream = raw.stream;
  return {
    userId: raw.broadcaster_user_id,
    slug: raw.slug,
    title: raw.stream_title ?? "",
    description: raw.channel_description ?? "",
    category: raw.category && raw.category.id > 0 ? { id: raw.category.id, name: raw.category.name } : null,
    live: stream?.is_live
      ? { viewers: stream.viewer_count ?? 0, startedAt: stream.start_time ?? null, mature: stream.is_mature ?? false }
      : null,
    subscribers: subscriberCount(raw),
  };
}

export async function getChannelsBySlug(slugs: readonly string[]): Promise<Channel[]> {
  const batches = chunk(slugs, MAX_SLUGS).map((batch) =>
    official("/public/v1/channels", ResponseSchema, { query: repeatParam("slug", batch) }),
  );
  return (await Promise.all(batches)).flatMap((response) => response.data.map(toChannel));
}

/**
 * A channel by the name its address shows. Kick turns `_` into `-` in some slugs (adin_ross → adin-ross) and keeps it in others
 * (the_ghost), so there is no telling which from the name: ask for both and take the one that exists, hyphen first.
 */
export async function getChannelByName(name: string): Promise<Channel | null> {
  const lower = name.trim().toLowerCase();
  const candidates = [...new Set([lower.replace(/_/g, "-"), lower.replace(/-/g, "_")])];
  const found = await getChannelsBySlug(candidates);
  for (const slug of candidates) {
    const channel = found.find((c) => c.slug === slug);
    if (channel) return channel;
  }
  return null;
}

/** `null` when no channel has this slug. */
export async function getChannelBySlug(slug: string): Promise<Channel | null> {
  const [channel] = await getChannelsBySlug([slug]);
  return channel ?? null;
}
