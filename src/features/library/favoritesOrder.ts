/** Pure parts of the favorite channels: how the sidebar splits the follows, and how a reorder of some of them updates the whole order. */

import { keyOf, type Platform } from "@/lib/channelKey";

export interface RailFollow {
  slug: string;
  userId: number;
  name: string;
  platform?: Platform;
}

export interface RailSections<F extends RailFollow, S> {
  /** Favorites that are live, in the user's own order. */
  favorites: Array<{ follow: F; stream: S }>;
  /** Other live channels, most viewers first. */
  live: Array<{ follow: F; stream: S & { viewers: number } }>;
  /** Offline channels: favorites first, in the user's order, then the rest by name. */
  offline: F[];
}

/** Splits the follows for the sidebar. `favorites` is the ordered list of favorite channel keys (a Kick key is the lowercase slug). */
export function railSections<F extends RailFollow, S extends { viewers: number }>(
  follows: readonly F[],
  streams: ReadonlyMap<string, S>,
  favorites: readonly string[],
): RailSections<F, S> {
  const rank = new Map(favorites.map((slug, index) => [slug, index]));
  const rankOf = (f: F) => rank.get(keyOf({ slug: f.slug.toLowerCase(), platform: f.platform }));
  const liveOnes = follows.flatMap((follow) => {
    const stream = streams.get(keyOf(follow));
    return stream ? [{ follow, stream }] : [];
  });
  const byRank = (a: { follow: F }, b: { follow: F }) => (rankOf(a.follow) ?? 0) - (rankOf(b.follow) ?? 0);
  const offline = follows
    .filter((f) => !streams.has(keyOf(f)))
    .sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  return {
    favorites: liveOnes.filter((l) => rankOf(l.follow) !== undefined).sort(byRank),
    live: liveOnes.filter((l) => rankOf(l.follow) === undefined).sort((a, b) => b.stream.viewers - a.stream.viewers),
    offline,
  };
}

/**
 * The full favorites order after the `subset` of it (say, the live ones in the sidebar) was rearranged: the subset's items
 * take the places the subset had, in the new order, and everything else stays where it was.
 */
export function applySubsetOrder(all: readonly string[], reordered: readonly string[]): string[] {
  const inSubset = new Set(reordered);
  const queue = [...reordered];
  return all.map((slug) => (inSubset.has(slug) ? (queue.shift() as string) : slug));
}
