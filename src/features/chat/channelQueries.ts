/** What the channel's header, the bar over its chat and a partner's blocks all show, asked for once. */
import { queryOptions } from "@tanstack/react-query";
import { getChannelGoals } from "@/kick/unofficial/goals";
import { getGiftLeaderboards, getKicksLeaderboards } from "@/kick/unofficial/leaderboards";

export const goalsQuery = (slug: string) =>
  queryOptions({
    queryKey: ["channel-goals", slug],
    queryFn: () => getChannelGoals(slug),
    // Kept current by the chat socket's goal events (useChat); the slow refetch covers events missed while it was down.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  });

export const giftsQuery = (slug: string) =>
  queryOptions({
    queryKey: ["gift-leaderboards", slug],
    queryFn: () => getGiftLeaderboards(slug),
    staleTime: 60_000,
    refetchInterval: 2 * 60_000,
  });

export const kicksQuery = (channelId: number | undefined) =>
  queryOptions({
    queryKey: ["kicks-leaderboards", channelId],
    queryFn: () => getKicksLeaderboards(channelId!),
    // KICKs boards move slowly and share web.kick.com's limit with the chat history: asked less often than the sub boards.
    staleTime: 4 * 60_000,
    refetchInterval: 5 * 60_000,
  });
