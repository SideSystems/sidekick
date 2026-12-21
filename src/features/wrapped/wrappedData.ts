/**
 * What SideKick Wrapped is built from before the app kept any statistics of its own: the follows on both platforms with the day
 * each began, Kick sub lengths, and the emotes sent from SideKick. Kick tells the follow date and sub length only one channel at
 * a time (/channels/{slug}/me), so those answers are kept on disk and asked again only when older than a week.
 */
import { z } from "zod";
import { readPersisted, writePersisted } from "@/lib/persist";
import { toKickError } from "@/kick/errors";
import { getSubscriptionDetails } from "@/kick/unofficial/subscriptions";
import { helix } from "@/platforms/twitch/session";
import { useLibrary } from "@/features/library/library";
import { EmoteUsageSchema, useEmoteUsage } from "@/features/emotes/emoteUsage";
import type { EmoteSet } from "@/kick/emotes";
import { getSevenTvChannel, getSevenTvGlobal } from "@/kick/thirdParty/sevenTv";
import { getKickEmoteSets } from "@/kick/unofficial/kickEmotes";
import { loadTwitchEmoteSets } from "@/platforms/twitch/emotes";

export type WrapPlatform = "kick" | "twitch";

export interface WrapChannel {
  slug: string;
  name: string;
  avatarUrl: string | null;
  platform: WrapPlatform;
  /** When the follow began (ms); null when the platform did not say. */
  since: number | null;
  /** Kick sub months in total; 0 on Twitch, which tells an app nothing about subs. */
  subMonths: number;
}

export interface WrapEmote {
  name: string;
  url: string | null;
  uses: number;
}

export interface WrapData {
  channels: WrapChannel[];
  emotes: WrapEmote[];
}

const StandingSchema = z.record(z.string(), z.object({ since: z.number().nullable(), months: z.number(), at: z.number() }));
type Standing = z.infer<typeof StandingSchema>;

const STANDING_KEY = "wrapped-standing";
const STANDING_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** Kick limits requests that come close together: a few at once, and a refused one waits as long as Kick asks. */
const WORKERS = 3;
const RETRIES = 3;

async function kickStanding(slug: string): Promise<{ since: number | null; months: number } | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const d = await getSubscriptionDetails(slug);
      return { since: d.followingSince ? Date.parse(d.followingSince) || null : null, months: d.months };
    } catch (error) {
      const kick = toKickError(error);
      if (kick.kind !== "rate_limited" || attempt >= RETRIES) return null;
      await new Promise((resolve) => setTimeout(resolve, (kick.retryAfterSecs ?? 5) * 1000));
    }
  }
}

const TwitchPageSchema = z.object({
  data: z.array(z.object({ broadcaster_login: z.string(), followed_at: z.string() })),
  pagination: z.object({ cursor: z.string().optional() }).optional(),
});

/** Twitch follow dates by login (Helix /channels/followed carries `followed_at`). */
async function twitchFollowDates(userId: string): Promise<Map<string, number>> {
  const dates = new Map<string, number>();
  let after: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const query: Array<[string, string]> = [
      ["user_id", userId],
      ["first", "100"],
    ];
    if (after) query.push(["after", after]);
    const { data, pagination } = TwitchPageSchema.parse(await helix("/channels/followed", query));
    for (const f of data) dates.set(f.broadcaster_login.toLowerCase(), Date.parse(f.followed_at));
    after = pagination?.cursor;
    if (!after) break;
  }
  return dates;
}

/** Loads everything; `onProgress` gets how many Kick channels are known of how many. */
export async function loadWrapData(twitchUserId: string | null, onProgress: (done: number, total: number) => void): Promise<WrapData> {
  const lib = useLibrary.getState();
  const kickFollows = lib.follows.filter((f) => (f.platform ?? "kick") === "kick");
  const twitchFollows = [...new Map([...lib.twitchManual, ...lib.twitchSynced].map((f) => [f.slug.toLowerCase(), f])).values()];

  const twitchDates = twitchUserId
    ? await twitchFollowDates(twitchUserId).catch(() => new Map<string, number>())
    : new Map<string, number>();

  const standing: Standing = (await readPersisted(STANDING_KEY, StandingSchema).catch(() => undefined)) ?? {};
  const now = Date.now();
  const todo = kickFollows.map((f) => f.slug).filter((slug) => !standing[slug] || now - standing[slug].at > STANDING_MAX_AGE_MS);
  let done = kickFollows.length - todo.length;
  onProgress(done, kickFollows.length);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const slug = todo[next++]!;
      const s = await kickStanding(slug);
      if (s) standing[slug] = { ...s, at: Date.now() };
      onProgress(++done, kickFollows.length);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  void writePersisted(STANDING_KEY, standing);

  const channels: WrapChannel[] = [
    ...kickFollows.map((f) => ({
      slug: f.slug,
      name: f.name,
      avatarUrl: f.avatarUrl,
      platform: "kick" as const,
      since: standing[f.slug]?.since ?? f.followedAt ?? null,
      subMonths: standing[f.slug]?.months ?? 0,
    })),
    ...twitchFollows.map((f) => ({
      slug: f.slug,
      name: f.name,
      avatarUrl: f.avatarUrl,
      platform: "twitch" as const,
      since: twitchDates.get(f.slug.toLowerCase()) ?? f.followedAt ?? null,
      subMonths: 0,
    })),
  ];

  // Read from disk, not the store: a dev hot reload leaves the store empty until the app restarts.
  const usage = (await readPersisted("emote-usage", EmoteUsageSchema).catch(() => undefined)) ?? useEmoteUsage.getState();
  const { used, pictures } = usage;
  const emotes: WrapEmote[] = Object.entries(used)
    .sort(([, a], [, b]) => b[0] - a[0] || b[1] - a[1])
    .slice(0, 5)
    .map(([key, [uses]]) => ({ name: key.slice(key.indexOf(":") + 1), url: pictures[key] ?? null, uses }));
  if (emotes.some((e) => !e.url)) {
    // Every top name goes in, also the ones with a picture: together they tell which channel the emotes come from.
    const found = await findEmotePictures(emotes.map((e) => e.name));
    for (const e of emotes) e.url ??= found.get(e.name) ?? null;
  }

  return { channels, emotes: emotes.map((e) => ({ ...e, url: e.url && largeEmote(e.url) })) };
}

/** Channels searched for an emote's picture, the recently watched first: its emote is most likely one of theirs. */
const MAX_CHANNELS_SEARCHED = 40;

/**
 * Pictures for emotes sent before the app kept them, found by name in the emote sets of the user's channels. Many channels
 * have an emote of the same name, each its own picture, so the channel whose sets hold the most of the names is taken to be
 * where they were sent, and its pictures win; a name it lacks comes from the next best channel, and 7TV's global set last.
 */
async function findEmotePictures(names: readonly string[]): Promise<Map<string, string>> {
  const wanted = new Set(names);
  const lib = useLibrary.getState();
  const seen = new Set<string>();
  const channels = [...lib.recents, ...lib.follows, ...lib.twitchSynced, ...lib.twitchManual]
    .filter((c) => {
      const key = (c.platform ?? "kick") + ":" + c.slug;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_CHANNELS_SEARCHED);
  const perChannel = await Promise.all(
    channels.map(async (c) => {
      const twitch = c.platform === "twitch";
      const sets = await Promise.all([
        getSevenTvChannel(c.userId, twitch ? "twitch" : "kick").catch(() => null),
        ...(twitch ? [loadTwitchEmoteSets(c.userId).catch(() => [])] : [getKickEmoteSets(c.slug, false).catch(() => [])]),
      ]);
      return pick(sets.flat(), wanted);
    }),
  );
  return bestPictures(perChannel, pick([await getSevenTvGlobal().catch(() => null)], wanted));
}

function pick(sets: ReadonlyArray<EmoteSet | null>, wanted: ReadonlySet<string>): Map<string, string> {
  const hits = new Map<string, string>();
  for (const set of sets) for (const e of set?.emotes ?? []) if (wanted.has(e.name) && !hits.has(e.name)) hits.set(e.name, e.url);
  return hits;
}

/** Each name's picture from the channel holding the most names (the earlier one on a tie), then from the global set. */
export function bestPictures(
  perChannel: ReadonlyArray<ReadonlyMap<string, string>>,
  global: ReadonlyMap<string, string>,
): Map<string, string> {
  const ranked = perChannel.map((hits, i) => ({ hits, i })).sort((x, y) => y.hits.size - x.hits.size || x.i - y.i);
  const out = new Map<string, string>();
  for (const { hits } of [...ranked, { hits: global }]) for (const [name, url] of hits) if (!out.has(name)) out.set(name, url);
  return out;
}

/** The emote's picture at the largest size its CDN has: chat keeps the small one, a Wrapped slide shows it big. */
export function largeEmote(url: string): string {
  return url
    .replace(/^(https:\/\/cdn\.7tv\.app\/emote\/\w+)\/[1-4]x\.(webp|avif|gif|png)$/, "$1/4x.avif")
    .replace(/^(https:\/\/cdn\.betterttv\.net\/emote\/\w+)\/[12]x(\.\w+)?$/, "$1/3x$2")
    .replace(/^(https:\/\/static-cdn\.jtvnw\.net\/emoticons\/v2\/.+)\/[12]\.0$/, "$1/3.0");
}
