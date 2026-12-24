import { useEffect } from "react";
import { isKickKey } from "@/lib/channelKey";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { getChannelBySlug } from "@/kick/official/channels";
import { getUsers } from "@/kick/official/users";
import { useSession } from "@/features/auth/session";
import { recordWatch } from "@/features/library/library";
import type { ChannelIdentity } from "@/lib/channelIdentity";

export const CHANNEL_REFRESH_MS = 60_000;

/** The query itself, shared with the prefetch on hover. */
export const channelQuery = (slug: string) =>
  queryOptions({ queryKey: ["channel", slug], queryFn: () => getChannelBySlug(slug), staleTime: 30_000 });

/** Channel metadata + display identity from the official API. */
export function useChannel(slug: string) {
  const canQuery = useSession((s) => s.phase !== "booting" && s.phase !== "setup");

  const channel = useQuery({
    ...channelQuery(slug),
    enabled: canQuery && isKickKey(slug),
    refetchInterval: CHANNEL_REFRESH_MS,
  });

  const userId = channel.data?.userId;
  const user = useQuery({
    queryKey: ["user", userId],
    queryFn: async () => (await getUsers([userId as number]))[0] ?? null,
    enabled: userId !== undefined,
    staleTime: 10 * 60_000,
  });

  const identity: ChannelIdentity | null = channel.data
    ? {
        slug: channel.data.slug,
        userId: channel.data.userId,
        name: user.data?.name ?? channel.data.slug,
        avatarUrl: user.data?.avatarUrl ?? null,
      }
    : null;

  // Record once the real display name is known (or the lookup settled without one).
  const ready = channel.data && !user.isPending;
  // Keyed on the slug on purpose: once per channel visit, not on every refetch.
  useEffect(() => {
    if (ready && identity) recordWatch(identity);
  }, [ready, identity?.slug]);

  return { channel, identity };
}
