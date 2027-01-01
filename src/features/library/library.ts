/**
 * The user's channel library: follows and recently watched.
 *
 * Follows have two sources:
 * - `kick` — signed in with the kick.com session: the list mirrors the account
 *   (website API, undocumented) and Follow/Unfollow change it on Kick;
 * - `local` — otherwise: kept in this app only.
 * The local list is set aside while Kick is the source and comes back on
 * sign-out. The rest of the app only sees `useLibrary`.
 */
import { z } from "zod";
import { create } from "zustand";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { getChannelBySlug, getChannelsBySlug } from "@/kick/official/channels";
import { getUsers } from "@/kick/official/users";
import { toKickError } from "@/kick/errors";
import { getKickFollows, setKickFollow, type KickFollow } from "@/kick/unofficial/follows";
import { markKickSessionExpired } from "@/features/auth/kickSession";
import { ChannelIdentitySchema, type ChannelIdentity } from "@/lib/channelIdentity";
import { keyOf, parseChannelKey } from "@/lib/channelKey";
import { getTwitchUsers } from "@/platforms/twitch/live";

const FollowSchema = ChannelIdentitySchema.extend({
  addedAt: z.number(),
  /** Set only when followed from this app — Kick doesn't report when a follow started. */
  followedAt: z.number().optional(),
});

export const LibrarySchema = z.object({
  follows: z.array(FollowSchema),
  recents: z.array(ChannelIdentitySchema.extend({ watchedAt: z.number() })),
  source: z.enum(["local", "kick"]).default("local"),
  /** The local list, kept while Kick is the source. */
  localFollows: z.array(FollowSchema).default([]),
  /** Twitch channels followed in this app (Twitch lets no app follow on the account); kept on Twitch sign-out. */
  twitchManual: z.array(FollowSchema).default([]),
  /** Mirror of the signed-in Twitch account's follows; replaced on each sync, dropped on sign-out. */
  twitchSynced: z.array(FollowSchema).default([]),
});

type Follow = z.infer<typeof FollowSchema>;
type Library = z.infer<typeof LibrarySchema>;
export type FollowSource = Library["source"];

const STORAGE_KEY = "library";
const MAX_RECENTS = 12;

export const useLibrary = create<Library & { loaded: boolean }>(() => ({
  follows: [],
  recents: [],
  source: "local",
  localFollows: [],
  twitchManual: [],
  twitchSynced: [],
  loaded: false,
}));

function persist(): void {
  const { follows, recents, source, localFollows, twitchManual, twitchSynced } = useLibrary.getState();
  void writePersisted(STORAGE_KEY, { follows, recents, source, localFollows, twitchManual, twitchSynced });
}

export const followKeyOf = keyOf;

/** Every followed channel the app shows: the Kick follows (`follows`, unchanged since before Twitch), then the Twitch ones. */
export function allFollows(lib: Pick<Library, "follows" | "twitchManual" | "twitchSynced">): Follow[] {
  const twitch = new Map<string, Follow>();
  for (const f of [...lib.twitchManual, ...lib.twitchSynced]) if (!twitch.has(followKeyOf(f))) twitch.set(followKeyOf(f), f);
  return [...lib.follows, ...twitch.values()];
}

let allFollowsCache: { from: unknown[]; value: Follow[] } = { from: [], value: [] };

/** `allFollows` of the library, the same array until one of its lists changes. */
export function useAllFollows(): Follow[] {
  return useLibrary((s) => {
    const from = [s.follows, s.twitchManual, s.twitchSynced];
    if (from.some((list, i) => list !== allFollowsCache.from[i])) allFollowsCache = { from, value: allFollows(s) };
    return allFollowsCache.value;
  });
}

export function isSyncedTwitchFollow(key: string): boolean {
  return useLibrary.getState().twitchSynced.some((f) => followKeyOf(f) === key);
}

export function setTwitchSynced(identities: readonly ChannelIdentity[]): void {
  const known = new Map(useLibrary.getState().twitchSynced.map((f) => [followKeyOf(f), f]));
  const now = Date.now();
  const twitchSynced = identities.map((i): Follow => {
    const entry = { ...i, slug: i.slug.toLowerCase(), platform: "twitch" as const };
    return { ...entry, addedAt: known.get(followKeyOf(entry))?.addedAt ?? now };
  });
  useLibrary.setState({ twitchSynced });
  persist();
}

export function clearTwitchSynced(): void {
  useLibrary.setState({ twitchSynced: [] });
  persist();
}

export async function loadLibrary(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, LibrarySchema).catch(() => undefined);
  useLibrary.setState({
    follows: stored?.follows ?? [],
    recents: stored?.recents ?? [],
    source: stored?.source ?? "local",
    localFollows: stored?.localFollows ?? [],
    twitchManual: stored?.twitchManual ?? [],
    twitchSynced: stored?.twitchSynced ?? [],
    loaded: true,
  });
  followPersisted(STORAGE_KEY, LibrarySchema, ({ follows, recents, source, localFollows, twitchManual, twitchSynced }) =>
    useLibrary.setState({ follows, recents, source, localFollows, twitchManual, twitchSynced }),
  );
}

/** Takes a channel key; a bare slug is a Kick channel, as before. */
export function isFollowing(slug: string): boolean {
  const key = slug.toLowerCase();
  if (parseChannelKey(key).platform !== "kick") return allFollows(useLibrary.getState()).some((f) => followKeyOf(f) === key);
  return useLibrary.getState().follows.some((f) => f.slug.toLowerCase() === key);
}

/** An expired kick.com session flips the app back to local follows. */
export function reportKickError(error: unknown): void {
  if (toKickError(error).kind === "web_session_required") markKickSessionExpired();
}

let kickFollowed: (slug: string) => Promise<void> = async () => undefined;

/** Called after Kick took a follow, from wherever it was made: Kick sets the channel's bell with it. `follow` waits for it. */
export function onKickFollowed(listener: (slug: string) => Promise<void>): void {
  kickFollowed = listener;
}

/** Follows the channel — on the Kick account when Kick is the source (optimistic, reverted on failure). */
export async function follow(identity: ChannelIdentity): Promise<void> {
  if (identity.platform === "twitch") return followTwitch(identity);
  if (isFollowing(identity.slug)) return;
  const now = Date.now();
  const entry: Follow = { ...identity, slug: identity.slug.toLowerCase(), addedAt: now, followedAt: now };
  useLibrary.setState((s) => ({ follows: [...s.follows, entry] }));
  persist();
  if (useLibrary.getState().source !== "kick") return;
  try {
    await setKickFollow(entry.slug, true);
  } catch (error) {
    useLibrary.setState((s) => ({ follows: s.follows.filter((f) => f.slug !== entry.slug) }));
    persist();
    reportKickError(error);
    throw error;
  }
  await kickFollowed(entry.slug);
}

function followTwitch(identity: ChannelIdentity): void {
  const entry: Follow = { ...identity, slug: identity.slug.toLowerCase(), addedAt: Date.now(), followedAt: Date.now() };
  if (useLibrary.getState().twitchManual.some((f) => followKeyOf(f) === followKeyOf(entry))) return;
  useLibrary.setState((s) => ({ twitchManual: [...s.twitchManual, entry] }));
  persist();
}

/** Takes a channel key. A Twitch follow synced from the account stays (only twitch.tv can end it). */
export async function unfollow(slug: string): Promise<void> {
  const key = slug.toLowerCase();
  if (parseChannelKey(key).platform === "twitch") {
    useLibrary.setState((s) => ({ twitchManual: s.twitchManual.filter((f) => followKeyOf(f) !== key) }));
    persist();
    return;
  }
  const removed = useLibrary.getState().follows.find((f) => f.slug.toLowerCase() === key);
  if (!removed) return;
  useLibrary.setState((s) => ({ follows: s.follows.filter((f) => f !== removed) }));
  persist();
  if (useLibrary.getState().source !== "kick") return;
  try {
    await setKickFollow(key, false);
  } catch (error) {
    useLibrary.setState((s) => ({ follows: [...s.follows, removed] }));
    persist();
    reportKickError(error);
    throw error;
  }
}

/**
 * Mirrors the Kick account's follows into the library. Kick's list has no user
 * ids (needed for live status), so unknown slugs are resolved once through the
 * official channels API and remembered.
 */
/** Progress of the follow sync, for the "loading your follows" indicators. */
export const useFollowSync = create<{ loading: boolean; loaded: number }>(() => ({ loading: false, loaded: 0 }));

export async function syncKickFollows(): Promise<void> {
  const initial = useLibrary.getState();
  // First sync of a Kick account: show the list growing page by page. A refresh of a list that
  // is already there stays silent and swaps in the result at the end.
  const progressive = initial.source !== "kick" || initial.follows.length === 0;
  const localFollows = initial.source === "local" ? initial.follows : initial.localFollows;
  const known = new Map(initial.follows.map((f) => [f.slug.toLowerCase(), f]));
  const userIdBySlug = new Map<string, number>();
  const requested = new Set<string>();
  const lookups = new Set<Promise<void>>();
  let publishing: Promise<void> = Promise.resolve();

  const build = (remote: readonly KickFollow[]): Follow[] =>
    remote.flatMap((r): Follow[] => {
      const existing = known.get(r.slug);
      const userId = existing?.userId ?? userIdBySlug.get(r.slug);
      if (userId === undefined) return [];
      return [
        {
          slug: r.slug,
          userId,
          name: r.name,
          avatarUrl: r.avatarUrl ?? existing?.avatarUrl ?? null,
          addedAt: existing?.addedAt ?? Date.now(),
          followedAt: existing?.followedAt,
        },
      ];
    });

  if (progressive) useFollowSync.setState({ loading: true, loaded: 0 });
  try {
    const remote = await getKickFollows((soFar) => {
      // Look the new channels up while the next page is already on its way.
      const missing = soFar.filter((r) => !known.has(r.slug) && !requested.has(r.slug)).map((r) => r.slug);
      for (const slug of missing) requested.add(slug);
      const lookup = (missing.length > 0 ? getChannelsBySlug(missing) : Promise.resolve([])).then((channels) => {
        for (const c of channels) userIdBySlug.set(c.slug.toLowerCase(), c.userId);
      });
      lookups.add(lookup);
      if (progressive) {
        useFollowSync.setState({ loaded: soFar.length });
        publishing = publishing.then(async () => {
          await lookup;
          useLibrary.setState({ follows: build(soFar), source: "kick", localFollows });
        });
      }
    });
    await Promise.all(lookups);
    await publishing;
    useLibrary.setState({ follows: build(remote), source: "kick", localFollows });
    persist();
  } finally {
    if (progressive) useFollowSync.setState({ loading: false });
  }
}

/** Back to app-only follows (signed out of kick.com): restore the local list. */
export function restoreLocalFollows(): void {
  const state = useLibrary.getState();
  if (state.source === "local") return;
  useLibrary.setState({ follows: state.localFollows, source: "local", localFollows: [] });
  persist();
}

export function recordWatch(identity: ChannelIdentity): void {
  useLibrary.setState((s) => ({
    recents: [{ ...identity, watchedAt: Date.now() }, ...s.recents.filter((r) => followKeyOf(r) !== followKeyOf(identity))].slice(
      0,
      MAX_RECENTS,
    ),
  }));
  persist();
}

/** Looks up display name and avatar for a slug via the official API. `null` if no such channel. */
export async function resolveChannelIdentity(slug: string): Promise<ChannelIdentity | null> {
  const key = parseChannelKey(slug);
  if (key.platform === "twitch") return (await getTwitchUsers([key.slug])).identities[0] ?? null;
  const channel = await getChannelBySlug(slug);
  if (!channel) return null;
  const [user] = await getUsers([channel.userId]);
  return {
    slug: channel.slug,
    userId: channel.userId,
    name: user?.name ?? channel.slug,
    avatarUrl: user?.avatarUrl ?? null,
  };
}

const SLUG_PATTERN = /^[A-Za-z0-9_-]{1,25}$/;

/** Accepts `name`, `kick.com/name` or a full channel URL. */
export function normalizeSlug(input: string): string | null {
  const trimmed = input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?kick\.com\//i, "")
    .replace(/\/.*$/, "");
  return SLUG_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}
