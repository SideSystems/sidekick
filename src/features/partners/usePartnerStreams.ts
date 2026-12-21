import { useQuery } from "@tanstack/react-query";
import { getLiveStreamsForUsers } from "@/kick/official/livestreams";
import { getUsers } from "@/kick/official/users";
import { stageOrder } from "./partnerStage";
import { usePartnerStore } from "./partners";

const REFRESH_MS = 60_000;

/** Partners who are live right now, most watched first. `undefined` while loading, empty when nobody streams. */
export function usePartnerStreams() {
  const ids = usePartnerStore((s) => s.partners.map((p) => p.kickUserId).join());
  const query = useQuery({
    queryKey: ["partner-streams", ids],
    queryFn: async () => {
      const streams = await getLiveStreamsForUsers(ids.split(",").map(Number));
      return streams.sort((a, b) => b.viewers - a.viewers);
    },
    enabled: ids !== "",
    staleTime: REFRESH_MS / 2,
    refetchInterval: REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  return { streams: ids === "" ? [] : query.data, error: query.error };
}

/** Every partner with their stream and picture, the live ones first. `loading` until it is known who is live. */
export function usePartnerPeople() {
  const partners = usePartnerStore((s) => s.partners);
  const { streams, error } = usePartnerStreams();
  const ids = partners.map((p) => p.kickUserId);
  // The streams bring the pictures of the live ones; this is for the rest.
  const avatars = useQuery({
    queryKey: ["partner-avatars", ids.join()],
    queryFn: async () => new Map((await getUsers(ids)).map((user) => [user.id, user.avatarUrl])),
    enabled: ids.length > 0,
    staleTime: 60 * 60_000,
  }).data;
  return { people: stageOrder(partners, streams ?? [], avatars), loading: !streams && !error, error };
}
