/** The Twitch emotes the signed-in user may use (Helix): their subs, follower emotes of the open channel, Twitch's own. */
import { z } from "zod";
import type { Emote, EmoteSet } from "@/kick/emotes";
import { twitchEmote } from "./emotes";
import { helix } from "./session";

export const EMOTES_SCOPE = "user:read:emotes";

/** A guard against a cursor that never ends. */
const MAX_PAGES = 100;
/** Helix takes at most this many ids in one `/users` request. */
const USERS_PER_REQUEST = 100;

const EmotesPage = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string(), emote_type: z.string(), owner_id: z.string() })),
  pagination: z.object({ cursor: z.string().optional() }).optional(),
});
const UsersSchema = z.object({ data: z.array(z.object({ id: z.string(), display_name: z.string(), profile_image_url: z.string() })) });

type UserEmote = z.infer<typeof EmotesPage>["data"][number];
type Owner = { name: string; avatarUrl: string | null };

/** One set per channel, the open channel's first, then by name; what belongs to no channel comes last. */
export function groupUserEmotes(emotes: readonly UserEmote[], owners: ReadonlyMap<string, Owner>, broadcasterId: string): EmoteSet[] {
  const byOwner = new Map<string, Map<string, Emote>>();
  for (const e of emotes) {
    // The old smilies are patterns (`\:-?\)`), not words that can be typed.
    if (e.emote_type === "smilies") continue;
    const owner = owners.has(e.owner_id) || e.owner_id === broadcasterId ? e.owner_id : "";
    const set = byOwner.get(owner) ?? new Map<string, Emote>();
    set.set(e.name, twitchEmote(e.id, e.name));
    byOwner.set(owner, set);
  }
  const rank = (id: string) => (id === broadcasterId ? 0 : id ? 1 : 2);
  return [...byOwner]
    .map(([id, set]) => ({
      id,
      name: owners.get(id)?.name ?? "Twitch",
      iconUrl: owners.get(id)?.avatarUrl ?? null,
      emotes: [...set.values()],
    }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
    .map(({ id, name, iconUrl, emotes: list }) => ({
      id: `twitch-${id || "global"}`,
      label: name,
      source: "twitch",
      iconUrl,
      emotes: list,
    }));
}

export async function loadTwitchUserEmotes(userId: string, broadcasterId: string): Promise<EmoteSet[]> {
  const emotes: UserEmote[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query: Array<[string, string]> = [
      ["user_id", userId],
      ["broadcaster_id", broadcasterId],
    ];
    if (after) query.push(["after", after]);
    const { data, pagination } = EmotesPage.parse(await helix("/chat/emotes/user", query));
    emotes.push(...data);
    after = pagination?.cursor;
    if (!after) break;
  }
  const ids = [...new Set(emotes.map((e) => e.owner_id))].filter((id) => /^[1-9]\d*$/.test(id));
  const owners = new Map<string, Owner>();
  for (let i = 0; i < ids.length; i += USERS_PER_REQUEST) {
    const chunk = ids.slice(i, i + USERS_PER_REQUEST).map((id): [string, string] => ["id", id]);
    // Without the names the emotes still work, in one common set.
    const users = UsersSchema.safeParse(await helix("/users", chunk).catch(() => null));
    for (const u of users.data?.data ?? []) owners.set(u.id, { name: u.display_name, avatarUrl: u.profile_image_url || null });
  }
  return groupUserEmotes(emotes, owners, broadcasterId);
}
