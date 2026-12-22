import { queryOptions, useQuery } from "@tanstack/react-query";
import { getChannelByName } from "@/kick/official/channels";
import { slugOf } from "@/lib/slug";

/** The channel behind a user name. */
export const ownSlugQuery = (name: string) =>
  queryOptions({ queryKey: ["own-slug", name], queryFn: () => getChannelByName(name), staleTime: Infinity });

/** The signed-in user's own channel slug as Kick has it (`_` or `-`); the guessed one until the lookup answers or if it fails. */
export function useOwnSlug(name: string): { slug: string; pending: boolean } {
  const { data, isPending } = useQuery(ownSlugQuery(name));
  return { slug: data?.slug ?? slugOf(name), pending: isPending };
}
