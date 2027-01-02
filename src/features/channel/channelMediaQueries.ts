import { notifyManager, queryOptions, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getClip,
  getChannelClips,
  getChannelClipsNewest,
  getChannelClipsBetween,
  getChannelClipsOldestFirst,
  getChannelVideos,
  getLiveRecording,
  getRecordingSource,
  getStoryboard,
  type ChannelVideo,
  type ClipSort,
} from "@/kick/unofficial/channelMedia";
import { pageUrlFor } from "@/app/crumbs";
import { toKickError } from "@/kick/errors";
import { isKickKey, parseChannelKey } from "@/lib/channelKey";
import { useKickSession } from "@/features/auth/kickSession";
import { webChannelQuery } from "./useWebChannel";
import { twitchVideoSource } from "@/platforms/twitch/media";

/** Recordings appear when a stream ends; a few minutes of staleness is fine. */
const MEDIA_STALE_MS = 5 * 60_000;

/**
 * One clip, shared by the chat card, its chip and the clip window. A clip made a moment ago is not known to Kick yet (404), and a
 * rate-limit wait may be running: both are asked again a few times instead of leaving the link without its card.
 */
export const clipQuery = (id: string) =>
  queryOptions({
    queryKey: ["clip", id],
    queryFn: () => getClip(id),
    staleTime: 10 * 60_000,
    gcTime: 5 * 60_000,
    retry: (failures, error) => {
      const kick = toKickError(error);
      return failures < 5 && (kick.kind === "rate_limited" || (kick.kind === "http" && kick.status === 404));
    },
    retryDelay: 4_000,
  });

export function useChannelVideos(slug: string, enabled = true) {
  const signedIn = useKickSession((s) => s.status === "connected");
  return useQuery({
    queryKey: ["channel-videos", slug, isKickKey(slug) && signedIn],
    queryFn: () => getChannelVideos(slug),
    staleTime: MEDIA_STALE_MS,
    enabled,
  });
}

/** `pageUrlFor` of an app path, with a Kick video's recording id from the channel's list; null until the list is there. */
export function usePageUrl(location: string): string | null {
  const [, first, slug = "", third, id] = location.split("/");
  const videos = useChannelVideos(slug, first === "c" && slug !== "" && third === "videos" && !!id);
  return pageUrlFor(location, videos.data?.find((v) => String(v.id) === id)?.recordingId);
}

/** Asks again whatever is cached (a query's `refetch`), and is done when the page has the answer, not only the cache. */
export async function askAgain(refetch: () => Promise<unknown>): Promise<void> {
  await refetch();
  await new Promise<void>((resolve) => notifyManager.schedule(resolve));
}

/**
 * Where a past broadcast plays from: the listed source, or one /playback lookup by its recording id. On Twitch (`slug` a Twitch key)
 * a fresh Usher master; `forbidden` says why Twitch won't play it (sub-only), "" when it doesn't say. `refresh` looks a signed
 * address up again, for when it ran out; the others stay as they are.
 */
export function useVideoSource(video: ChannelVideo | undefined, slug: string) {
  const twitch = parseChannelKey(slug).platform === "twitch";
  const signedIn = useKickSession((s) => s.status === "connected");
  const recordingId = video && !video.sourceUrl && !twitch ? video.recordingId : null;
  const lookup = useQuery({
    queryKey: ["recording-source", recordingId, signedIn],
    queryFn: () => getRecordingSource(recordingId!),
    enabled: recordingId !== null,
    // Signed web.kick.com VOD manifests expire after ~1 hour, and a missing (null) lookup should not stick forever.
    staleTime: (query) => (query.state.data ? 30 * 60_000 : 0),
  });
  const twitchLookup = useQuery({
    queryKey: ["twitch-video-source", video?.id],
    queryFn: () => twitchVideoSource(video!.id),
    enabled: twitch && video !== undefined,
    // The token in the URL expires; the player keeps the one it started with.
    staleTime: 10 * 60_000,
  });
  if (twitch) {
    const answer = twitchLookup.data;
    return {
      src: answer && "src" in answer ? answer.src : null,
      error: twitchLookup.error,
      missing: !!answer && "forbidden" in answer,
      forbidden: answer && "forbidden" in answer ? answer.forbidden : null,
      refresh: (): Promise<unknown> => Promise.resolve(),
    };
  }
  return {
    src: video?.sourceUrl ?? lookup.data ?? null,
    // A failed refresh leaves the old address, and the player with its "Try again" on the page.
    error: lookup.data ? null : lookup.error,
    missing: lookup.isSuccess && !lookup.data,
    forbidden: null,
    refresh: (): Promise<unknown> => (recordingId === null ? Promise.resolve() : askAgain(lookup.refetch)),
  };
}

/** Kick's seek previews of a recording; recordings listed without a web.kick.com id have none. */
export function useStoryboard(recordingId: string | null | undefined) {
  return useQuery({
    queryKey: ["storyboard", recordingId],
    queryFn: () => getStoryboard(recordingId!),
    enabled: !!recordingId,
    staleTime: Infinity,
  });
}

/** The ongoing broadcast's recording (rewind source); it appears shortly after going live. */
export function useLiveRecording(slug: string, live: boolean) {
  return useQuery({
    queryKey: ["live-recording", slug],
    queryFn: () => getLiveRecording(slug),
    enabled: live,
    staleTime: MEDIA_STALE_MS,
    // Kick lists the recording a little after the stream starts.
    refetchInterval: (query) => (query.state.data ? false : 60_000),
  });
}

/** `range` is [from, to) in ms; it lists those clips by date (`oldest` first or newest first) and ignores `sort`. */
export function useChannelClips(
  slug: string,
  sort: ClipSort,
  range: { from: number; to: number } | null = null,
  oldest = false,
  enabled = true,
) {
  const client = useQueryClient();
  // "Newest" on Kick reads the list kick.com's own clips tab shows; the older v2 list can be an hour behind.
  const newest = !range && sort === "date" && isKickKey(slug);
  return useInfiniteQuery({
    enabled,
    queryKey: ["channel-clips", slug, range ? `${range.from}-${range.to}` : sort, !!range && oldest],
    queryFn: async ({ pageParam }) => {
      if (range) return (oldest ? getChannelClipsOldestFirst : getChannelClipsBetween)(slug, range.from, range.to, pageParam);
      if (newest) return getChannelClipsNewest((await client.ensureQueryData(webChannelQuery(slug))).channelId, pageParam);
      return getChannelClips(slug, sort, pageParam);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: MEDIA_STALE_MS,
  });
}
