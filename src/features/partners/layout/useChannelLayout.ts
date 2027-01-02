/** A partner's blocks for their channel page, from the SideKick server. Nobody else's channel asks for any. */
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { call } from "@/lib/ipc";
import { usePartnerStore } from "../partners";
import { parseLayout, type Layout } from "./schema";

/** The server's own cache holds a layout about as long, so asking sooner would only bring the same one. */
const REFRESH_MS = 5 * 60_000;

/** A failed question is not repeated until the next round: the page is simply without blocks, or keeps those it has. */
export const layoutQuery = (kickUserId: number | null) =>
  queryOptions({
    queryKey: ["partner-layout", kickUserId],
    queryFn: async (): Promise<Layout | null> => {
      const saved = await call<{ blocks: unknown } | null>("partners_layout", { kickUserId });
      return saved && parseLayout({ v: 1, blocks: saved.blocks });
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
export function setChannelLayout(client: QueryClient, kickUserId: number, layout: Layout | null): void {
  client.setQueryData(layoutQuery(kickUserId).queryKey, layout);
}
