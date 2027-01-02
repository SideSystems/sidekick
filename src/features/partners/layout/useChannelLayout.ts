/** A partner's blocks for their channel page, from the SideKick server. Nobody else's channel asks for any. */
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { call } from "@/lib/ipc";
import { usePartnerStore } from "../partners";
import type { Layout } from "./schema";

/** The server's own cache holds a layout about as long, so asking sooner would only bring the same one. */
const REFRESH_MS = 5 * 60_000;

/** A failed question is not repeated until the next round: the page is simply without blocks, or keeps those it has. */
export const layoutQuery = (kickUserId: number | null) =>
  queryOptions({
    queryKey: ["partner-layout", kickUserId],
    queryFn: async (): Promise<Layout | null> => {
      const saved = await call<object | null>("partners_layout", { kickUserId });
      if (!saved) return null;
      // Only a partner's channel needs it, so it stays out of what the app loads at start.
      const { parseLayout } = await import("./schema");
      return parseLayout({ ...saved, v: 1 });
    },
    enabled: kickUserId !== null,
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS,
    retry: false,
  });

export function useChannelLayout(slug: string): Layout | null {
  const kickUserId = usePartnerStore((s) => s.bySlug.get(slug.toLowerCase())?.kickUserId ?? null);
  return useQuery(layoutQuery(kickUserId)).data ?? null;
}

/** Shows the person who published their new blocks at once, without waiting for the server's cache. */
export async function setChannelLayout(client: QueryClient, kickUserId: number, layout: Layout | null): Promise<void> {
  // A question already on its way would bring the old ones back.
  await client.cancelQueries({ queryKey: layoutQuery(kickUserId).queryKey });
  client.setQueryData(layoutQuery(kickUserId).queryKey, layout);
}
