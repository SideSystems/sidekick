import { z } from "zod";
import type { LiveStream } from "@/kick/types";
import { chunk, nonEmpty, official, repeatParam } from "./request";

/** GET /public/v1/users/livestreams accepts at most 100 user ids per call. */
const MAX_USER_IDS = 100;

const LivestreamSchema = z.object({
  title: z.string(),
  viewer_count: z.number(),
  started_at: z.string(),
  thumbnail: z.string().nullish(),
  broadcaster_user: z.object({ id: z.number(), username: z.string(), profile_picture: z.string().nullish() }),
  channel: z.object({ slug: z.string() }),
  category: z.object({ id: z.number(), name: z.string() }).nullish(),
  has_mature_content: z.boolean().nullish(),
});

const ResponseSchema = z.object({ data: z.array(LivestreamSchema).nullable() });

function toLiveStream(raw: z.infer<typeof LivestreamSchema>): LiveStream {
  return {
    userId: raw.broadcaster_user.id,
    slug: raw.channel.slug,
    username: raw.broadcaster_user.username,
    avatarUrl: nonEmpty(raw.broadcaster_user.profile_picture),
    title: raw.title,
    viewers: raw.viewer_count,
    startedAt: raw.started_at,
    thumbnailUrl: nonEmpty(raw.thumbnail),
    category: raw.category && raw.category.id > 0 ? { id: raw.category.id, name: raw.category.name } : null,
    mature: raw.has_mature_content ?? false,
  };
}

/** Live streams among the given broadcasters; offline ones are simply absent. */
export async function getLiveStreamsForUsers(userIds: readonly number[]): Promise<LiveStream[]> {
  const batches = chunk(userIds, MAX_USER_IDS).map((batch) =>
    official("/public/v1/users/livestreams", ResponseSchema, { query: repeatParam("user_id", batch) }),
  );
  return (await Promise.all(batches)).flatMap((response) => (response.data ?? []).map(toLiveStream));
}
