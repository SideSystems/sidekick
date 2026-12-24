import { z } from "zod";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { getTwitchUsers } from "./live";
import { helix } from "./session";

/** A guard against a cursor that never ends: 50 pages of 100. */
const MAX_PAGES = 50;

const PageSchema = z.object({
  data: z.array(z.object({ broadcaster_id: z.string(), broadcaster_login: z.string(), broadcaster_name: z.string() })),
  pagination: z.object({ cursor: z.string().optional() }).optional(),
});

/** The channels the Twitch user follows (Helix), with avatars from GQL where it knows them. */
export async function getTwitchFollows(userId: string): Promise<ChannelIdentity[]> {
  const follows: ChannelIdentity[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query: Array<[string, string]> = [
      ["user_id", userId],
      ["first", "100"],
    ];
    if (after) query.push(["after", after]);
    const { data, pagination } = PageSchema.parse(await helix("/channels/followed", query));
    for (const f of data)
      follows.push({
        slug: f.broadcaster_login,
        userId: Number(f.broadcaster_id),
        name: f.broadcaster_name,
        avatarUrl: null,
        platform: "twitch",
      });
    after = pagination?.cursor;
    if (!after) break;
  }
  const avatars = new Map(
    (await getTwitchUsers(follows.map((f) => f.slug)).catch(() => ({ identities: [] }))).identities.map((i) => [i.slug, i.avatarUrl]),
  );
  return follows.map((f) => ({ ...f, avatarUrl: avatars.get(f.slug) ?? null }));
}
