import { z } from "zod";
import type { LiveStream } from "@/kick/types";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { twitchCategorySlug } from "./directory";
import { twitchGql } from "./gql";

/** GQL's `users(logins:)` takes this many at once. */
const BATCH = 100;

const USERS_QUERY = `query Users($logins: [String!]) {
  users(logins: $logins) {
    id login displayName profileImageURL(width: 70)
    stream { title viewersCount createdAt previewImageURL(width: 440, height: 248) game { id name slug } contentClassificationLabels { id localizedName } }
  }
}`;

/** Labels Twitch only shows beside the stream; the player stops for every other one until the viewer confirms it. */
const UNGATED = new Set(["DebatedSocialIssuesAndPolitics", "ProfanityVulgarity"]);

function contentWarnings(labels: { id: string; localizedName: string }[] | null | undefined): string[] | undefined {
  const names = (labels ?? []).filter((l) => !UNGATED.has(l.id)).map((l) => l.localizedName);
  return names.length > 0 ? names : undefined;
}

const UserSchema = z.object({
  id: z.string(),
  login: z.string(),
  displayName: z.string(),
  profileImageURL: z.string().nullable(),
  stream: z
    .object({
      title: z.string().nullable(),
      viewersCount: z.number().nullable(),
      createdAt: z.string(),
      previewImageURL: z.string().nullable(),
      game: z.object({ id: z.string(), name: z.string(), slug: z.string().nullable() }).nullable(),
      contentClassificationLabels: z.array(z.object({ id: z.string(), localizedName: z.string() })).nullish(),
    })
    .nullable(),
});

const UsersSchema = z.object({ data: z.object({ users: z.array(UserSchema.nullable()) }).nullish() });

export interface TwitchUsers {
  identities: ChannelIdentity[];
  streams: LiveStream[];
}

export function parseTwitchUsers(raw: unknown): TwitchUsers {
  const parsed = UsersSchema.safeParse(raw);
  const users = parsed.success ? (parsed.data.data?.users ?? []).filter((u) => u !== null) : [];
  return {
    identities: users.map((u) => ({
      slug: u.login,
      userId: Number(u.id),
      name: u.displayName,
      avatarUrl: u.profileImageURL,
      platform: "twitch",
    })),
    streams: users.flatMap((u): LiveStream[] =>
      u.stream
        ? [
            {
              platform: "twitch",
              slug: u.login,
              userId: Number(u.id),
              username: u.displayName,
              avatarUrl: u.profileImageURL,
              title: u.stream.title ?? "",
              viewers: u.stream.viewersCount ?? 0,
              startedAt: u.stream.createdAt,
              thumbnailUrl: u.stream.previewImageURL,
              category: u.stream.game
                ? {
                    id: Number(u.stream.game.id),
                    name: u.stream.game.name,
                    slug: u.stream.game.slug ? twitchCategorySlug(u.stream.game.slug) : undefined,
                  }
                : null,
              mature: false,
              contentWarnings: contentWarnings(u.stream.contentClassificationLabels),
            },
          ]
        : [],
    ),
  };
}

/** Identity and live stream of each login (unknown logins are left out). */
export async function getTwitchUsers(logins: readonly string[]): Promise<TwitchUsers> {
  const batches: string[][] = [];
  for (let i = 0; i < logins.length; i += BATCH) batches.push(logins.slice(i, i + BATCH));
  const results = await Promise.all(batches.map(async (batch) => parseTwitchUsers(await twitchGql(USERS_QUERY, { logins: batch }))));
  return { identities: results.flatMap((r) => r.identities), streams: results.flatMap((r) => r.streams) };
}
