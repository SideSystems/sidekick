import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getLiveStreamsForUsers } from "@/kick/official/livestreams";
import type { LiveStream } from "@/kick/types";
import { useSession } from "@/features/auth/session";
import { keyOf, parseChannelKey, type Platform } from "@/lib/channelKey";
import { getTwitchUsers } from "@/platforms/twitch/live";
import { useAllFollows } from "./library";
import { useUserRealtimeConnected } from "@/features/notifications/useUserRealtime";

const VISIBLE_POLL_MS = 60_000;
/** Slower while hidden/in tray: enough for go-live notifications, gentle on rate limits. */
const HIDDEN_POLL_MS = 180_000;
/** Kick follows while the go-live push is connected: the push refetches at once, the poll is only a backstop (and covers channels added by hand). */
const PUSHED_POLL_MS = 5 * 60_000;

export interface LiveSnapshot {
  /** Live streams keyed by channel key (see `@/lib/channelKey`). */
  streams: ReadonlyMap<string, LiveStream>;
  /** The channel keys this poll covered (offline = covered but absent from `streams`). */
  coveredKeys: ReadonlySet<string>;
}

const EMPTY: LiveSnapshot = { streams: new Map(), coveredKeys: new Set() };

const pollOptions = {
  staleTime: 30_000,
  refetchInterval: () => (document.hidden ? HIDDEN_POLL_MS : VISIBLE_POLL_MS),
  refetchIntervalInBackground: true,
} as const;

function snapshotOf(platform: Platform, covered: readonly string[], streams: readonly LiveStream[]): LiveSnapshot {
  return { streams: new Map(streams.map((s) => [keyOf(s), s])), coveredKeys: new Set(covered.map((slug) => keyOf({ slug, platform }))) };
}

/** Kick streams keyed like the follows they belong to, matched by user id: a channel renamed since it was followed keeps its old slug here. */
export function kickSnapshot(follows: ReadonlyArray<{ slug: string; userId: number }>, streams: readonly LiveStream[]): LiveSnapshot {
  const slugOf = new Map(follows.map((f) => [f.userId, f.slug]));
  return {
    streams: new Map(streams.map((s) => [keyOf({ slug: slugOf.get(s.userId) ?? s.slug }), s])),
    coveredKeys: new Set(follows.map((f) => keyOf({ slug: f.slug }))),
  };
}

/** Live status for followed channels on every platform. One shared, deduplicated poll per platform for the whole app. */
export function useLiveFollows() {
  const follows = useAllFollows();
  const canQuery = useSession((s) => s.phase !== "booting" && s.phase !== "setup");
  const pushed = useUserRealtimeConnected();
  const kick = useMemo(() => follows.filter((f) => (f.platform ?? "kick") === "kick"), [follows]);
  const userIds = useMemo(() => kick.map((f) => f.userId).sort((a, b) => a - b), [kick]);
  const logins = useMemo(
    () =>
      follows
        .filter((f) => f.platform === "twitch")
        .map((f) => f.slug)
        .sort(),
    [follows],
  );

  const kickQuery = useQuery({
    queryKey: ["live-follows", userIds],
    queryFn: async (): Promise<LiveSnapshot> => {
      const streams = await getLiveStreamsForUsers(userIds);
      return kickSnapshot(kick, streams);
    },
    enabled: canQuery && userIds.length > 0,
    placeholderData: (previous) => previous,
    ...pollOptions,
    ...(pushed && { refetchInterval: PUSHED_POLL_MS }),
  });
  const twitchQuery = useQuery({
    queryKey: ["live-follows-twitch", logins],
    queryFn: async (): Promise<LiveSnapshot> => snapshotOf("twitch", logins, (await getTwitchUsers(logins)).streams),
    enabled: logins.length > 0,
    placeholderData: (previous) => previous,
    ...pollOptions,
  });

  const kickData = userIds.length > 0 ? kickQuery.data : undefined;
  const twitchData = logins.length > 0 ? twitchQuery.data : undefined;
  const snapshot = useMemo((): LiveSnapshot => {
    if (!twitchData) return kickData ?? EMPTY;
    if (!kickData) return twitchData;
    return {
      streams: new Map([...kickData.streams, ...twitchData.streams]),
      coveredKeys: new Set([...kickData.coveredKeys, ...twitchData.coveredKeys]),
    };
  }, [kickData, twitchData]);

  return {
    snapshot,
    isPending: (canQuery && userIds.length > 0 && kickQuery.isPending) || (logins.length > 0 && twitchQuery.isPending),
    error: kickQuery.error ?? twitchQuery.error,
  };
}

/** A followed channel the last poll covered and found offline. Known before the channel page has loaded anything of its own. */
export function isKnownOffline(
  follows: ReadonlyArray<{ slug: string; platform?: Platform }>,
  snapshot: LiveSnapshot,
  channel: string,
): boolean {
  const { platform, slug } = parseChannelKey(channel.toLowerCase());
  const key = keyOf({ slug, platform });
  const followed = follows.some((f) => keyOf({ slug: f.slug.toLowerCase(), platform: f.platform }) === key);
  return followed && snapshot.coveredKeys.has(key) && !snapshot.streams.has(key);
}

/** Takes a channel key; a bare slug is a Kick channel. */
export function useKnownOffline(channel: string): boolean {
  return isKnownOffline(useAllFollows(), useLiveFollows().snapshot, channel);
}
