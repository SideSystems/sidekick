import { useQuery } from "@tanstack/react-query";
import { isKickKey } from "@/lib/channelKey";
import { getChannelMe } from "@/kick/unofficial/kickEmotes";
import { useKickSession } from "@/features/auth/kickSession";

/** The viewer's sub access and moderator status in a channel (only when signed in to kick.com). */
export function useChannelMe(slug: string) {
  const signedIn = useKickSession((s) => s.status === "connected");
  const lower = slug.toLowerCase();
  return useQuery({
    queryKey: ["channel-me", lower],
    queryFn: () => getChannelMe(lower),
    enabled: signedIn && isKickKey(lower),
    staleTime: 10 * 60_000,
    // While banned, check now and then: an unban has to show without a reload.
    // After a failed read, try again too: the bell stays hidden until one succeeds.
    refetchInterval: (query) => (query.state.data?.ban ? 30_000 : query.state.status === "error" ? 60_000 : false),
  });
}
