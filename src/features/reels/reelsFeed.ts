import { getChannelClips, getTopClips, type ChannelClip, type ClipTime } from "@/kick/unofficial/channelMedia";
import { getLivestreams } from "@/kick/unofficial/categories";
import { readActivity, type Activity } from "@/features/wrapped/activity";
import { keyOf, parseChannelKey } from "@/lib/channelKey";

/** How many channels one page of a feed draws from, and how many clips each brings to it. */
export const CHANNELS_PER_PAGE = 6;
export const CLIPS_PER_CHANNEL = 3;

export type FeedKind = "following" | "local" | "world" | "category" | "saved";

/** The category feed's choice: one category, and the language its streamers speak (null: any). */
export interface CategoryFilter {
  category: { id: number; slug: string; name: string; bannerUrl?: string | null };
  language: string | null;
}

export interface Reel {
  clip: ChannelClip;
  /** The channel it is from. */
  channelKey: string;
  /** Who the channel is, when the feed knows (channels not followed); the page looks the followed ones up itself. */
  name?: string;
  avatarUrl?: string | null;
  /** Live viewers, when the feed found the channel live. */
  viewers?: number;
}

/** A feed without end: each call brings the next clips, `done` once there are none left. */
export interface ReelSource {
  next(): Promise<Reel[]>;
  readonly done: boolean;
}

/** Seconds watched per channel over every day counted. */
export function watchTotals(activity: Activity): Map<string, number> {
  const totals = new Map<string, number>();
  for (const day of Object.values(activity.days))
    for (const [key, seconds] of Object.entries(day.watch ?? {})) totals.set(key, (totals.get(key) ?? 0) + seconds);
  return totals;
}

/** The channels watched most first, then the follows not watched yet in the order they came. */
export function rankChannels(keys: readonly string[], watched: ReadonlyMap<string, number>): string[] {
  return keys
    .map((key, order) => ({ key, order, seconds: watched.get(key) ?? 0 }))
    .sort((a, b) => b.seconds - a.seconds || a.order - b.order)
    .map((c) => c.key);
}

/** One clip from each channel in turn, in the channels' order, so no streamer comes twice in a row while others are left. */
export function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const out: T[] = [];
  for (let round = 0; lists.some((list) => round < list.length); round++)
    for (const list of lists) if (round < list.length) out.push(list[round]!);
  return out;
}

interface Channel {
  key: string;
  name?: string;
  avatarUrl?: string | null;
  viewers?: number;
}

/** What is left to take from one channel: the clips fetched and not shown yet, and where its list goes on. */
interface Stream {
  channel: Channel;
  buffer: ChannelClip[];
  times: ClipTime[];
  cursor: string | null;
  exhausted: boolean;
}

/**
 * Channels taken in turns, `CHANNELS_PER_PAGE` a page, each bringing its next `CLIPS_PER_CHANNEL` most viewed clips. A channel's
 * list goes through `times` in order (the last month first, then all time), skipping clips already shown. `more` brings further
 * channels once every channel so far is used up (null when there are none).
 */
export function channelSource(
  times: ClipTime[],
  first: Channel[],
  more?: () => Promise<Channel[] | null>,
  keep: (clip: ChannelClip) => boolean = () => true,
): ReelSource {
  const streams: Stream[] = [];
  const known = new Set<string>();
  const seen = new Set<string>();
  const add = (channels: Channel[]) => {
    for (const channel of channels) {
      if (known.has(channel.key)) continue;
      known.add(channel.key);
      streams.push({ channel, buffer: [], times: [...times], cursor: null, exhausted: false });
    }
  };
  add(first);
  let turn = 0;
  let moreLeft = !!more;

  async function take(stream: Stream): Promise<Reel[]> {
    while (stream.buffer.length < CLIPS_PER_CHANNEL && !stream.exhausted) {
      const time = stream.times[0]!;
      try {
        const page = await getChannelClips(stream.channel.key, "view", stream.cursor, time);
        // A clip is taken once, even when the month's list and the all-time one both have it.
        for (const clip of page.clips) {
          if (seen.has(clip.id) || !keep(clip)) continue;
          seen.add(clip.id);
          stream.buffer.push(clip);
        }
        stream.cursor = page.nextCursor;
        if (stream.cursor) continue;
      } catch {
        // A channel that fails is left out; the others go on.
        stream.exhausted = true;
        break;
      }
      stream.times.shift();
      stream.exhausted = stream.times.length === 0;
    }
    const clips = stream.buffer.splice(0, CLIPS_PER_CHANNEL);
    const { key, name, avatarUrl, viewers } = stream.channel;
    return clips.map((clip) => ({ clip, channelKey: key, name, avatarUrl, viewers }));
  }

  const open = () => streams.filter((s) => !s.exhausted || s.buffer.length > 0);
  return {
    get done() {
      return open().length === 0 && !moreLeft;
    },
    async next() {
      // Pages that come out empty (channels with no clips) are skipped, so a page is never empty while clips are left.
      for (;;) {
        if (open().length === 0) {
          const found = moreLeft && more ? await more() : null;
          if (!found) {
            moreLeft = false;
            return [];
          }
          add(found);
          continue;
        }
        const live = open();
        const batch = Array.from({ length: Math.min(CHANNELS_PER_PAGE, live.length) }, (_, i) => live[(turn + i) % live.length]!);
        turn = (turn + batch.length) % Math.max(1, live.length);
        const reels = interleave(await Promise.all(batch.map(take)));
        if (reels.length > 0) return reels;
      }
    },
  };
}

/** Kick's most viewed clips of the stretch across the whole site (or one category, by its slug), page by page. */
export function topSource(time: ClipTime, category?: string, skip: (id: string) => boolean = () => false): ReelSource {
  let cursor: string | null = null;
  let done = false;
  const seen = new Set<string>();
  return {
    get done() {
      return done;
    },
    async next() {
      // Pages of clips all watched already are gone through, so a page is never empty while clips are left.
      while (!done) {
        const page = await getTopClips(time, cursor, category);
        cursor = page.nextCursor;
        done = !cursor || page.clips.length === 0;
        const reels = page.clips.flatMap((clip) => {
          if (seen.has(clip.id) || !clip.channelKey || skip(clip.id)) return [];
          seen.add(clip.id);
          return [{ clip, channelKey: clip.channelKey, name: clip.channel ?? undefined, avatarUrl: clip.channelAvatarUrl ?? null }];
        });
        if (reels.length > 0) return reels;
      }
      return [];
    },
  };
}

/**
 * Channels live now in these languages (and category, when given), leaving out `skip`, the most watched first; the next page of
 * them each time the feed runs out, null when there are no more.
 */
function liveChannels(languages: readonly string[], skip: ReadonlySet<string>, categoryId?: number): () => Promise<Channel[] | null> {
  const cursors = new Map<string, string | null | undefined>(languages.map((l) => [l, undefined]));
  return async () => {
    const open = languages.filter((l) => cursors.get(l) !== null);
    if (open.length === 0) return null;
    const pages = await Promise.all(
      open.map(async (language) => {
        const page = await getLivestreams({ language, categoryId, after: cursors.get(language) ?? null }).catch(() => ({
          streams: [],
          next: null,
        }));
        cursors.set(language, page.next);
        return page.streams;
      }),
    );
    return pages
      .flat()
      .sort((a, b) => b.viewers - a.viewers)
      .flatMap((s) => {
        const key = keyOf({ slug: s.slug });
        return skip.has(key) ? [] : [{ key, name: s.username, avatarUrl: s.avatarUrl, viewers: s.viewers }];
      });
  };
}

/**
 * A feed of the given kind from the start. `follows` are the followed channels' keys; `filter` is the category feed's choice;
 * `skip` leaves out clips (those watched already); `saved` is the Saved feed, all of it at once.
 */
export async function createSource(
  kind: FeedKind,
  options: { follows: readonly string[]; filter?: CategoryFilter; skip?: (id: string) => boolean; saved?: () => Reel[] },
): Promise<ReelSource> {
  const { follows, filter, skip = () => false } = options;
  const unseen = (clip: ChannelClip) => !skip(clip.id);
  if (kind === "saved") return onePage(options.saved?.() ?? []);
  if (kind === "world") return topSource("week", undefined, skip);
  if (kind === "local") return channelSource(["month"], [], liveChannels(["cs", "sk"], new Set(follows)), unseen);
  if (kind === "category" && filter) {
    const { category, language } = filter;
    // Clips don't say their language: with one chosen, the clips are those of the channels streaming it in this category now,
    // and only the ones made in it.
    if (!language) return topSource("month", category.slug, skip);
    return channelSource(["month"], [], liveChannels([language], new Set(), category.id), (c) => unseen(c) && c.category === category.name);
  }
  const ranked = rankChannels(follows, watchTotals(await readActivity()));
  return channelSource(
    ["month", "all"],
    ranked.map((key) => ({ key })),
    undefined,
    unseen,
  );
}

function onePage(reels: Reel[]): ReelSource {
  let done = false;
  return {
    get done() {
      return done;
    },
    async next() {
      done = true;
      return reels;
    },
  };
}

/** The slug a channel's clip link takes. */
export function reelChannelSlug(reel: Reel): string {
  return parseChannelKey(reel.channelKey).slug;
}
