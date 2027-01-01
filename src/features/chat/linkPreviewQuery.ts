import { queryOptions } from "@tanstack/react-query";
import { getLinkPreview } from "@/kick/linkPreview";

/** What a linked site calls the link, shared by its chip and a song's card. */
export const linkPreviewQuery = (url: string) =>
  queryOptions({
    queryKey: ["link-preview", url],
    queryFn: () => getLinkPreview(url),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
  });
