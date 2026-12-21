import { queryOptions, useQuery } from "@tanstack/react-query";
import { isKickKey } from "@/lib/channelKey";
import { getLiveChatRules, getWebChannel } from "@/kick/unofficial/webChannel";

/** Offline channels are checked every 30 s so playback starts when the stream begins. */
export const KICK_OFFLINE_POLL_MS = 30_000;

/** The query itself, shared with the player and channel views. */
export const webChannelQuery = (slug: string) =>
  queryOptions({ queryKey: ["web-channel", slug], queryFn: () => getWebChannel(slug), staleTime: 60_000 });

/**
 * Shared by player and chat (TanStack dedupes the request). While the channel
 * is offline it polls, so playback starts by itself when the stream begins.
 */
export function useWebChannel(slug: string) {
  return useQuery({
    ...webChannelQuery(slug),
    enabled: isKickKey(slug),
    refetchInterval: (query) => (query.state.data?.live === false ? KICK_OFFLINE_POLL_MS : false),
  });
}

/** Live chatroom rules (`/chatroom`); fetched separately so previews and fast channel switches don't double `kick.com` requests. */
export function useLiveChatRules(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["chat-rules", slug],
    queryFn: () => getLiveChatRules(slug),
    enabled: enabled && isKickKey(slug),
    staleTime: 60_000,
  });
}
