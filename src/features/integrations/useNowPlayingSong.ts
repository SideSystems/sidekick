import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getNowPlaying, type NowPlaying } from "@/kick/thirdParty/lanyard";

/** How often Lanyard is asked; a song's end triggers an earlier look. */
const POLL_MS = 5_000;

/** What the owner of a Discord account listens to on Spotify, or null. Every place that shows it shares one poll. */
export function useNowPlayingSong(discordId: string | null): NowPlaying | null {
  const { data, refetch } = useQuery({
    queryKey: ["now-playing", discordId],
    queryFn: () => getNowPlaying(discordId as string),
    enabled: discordId !== null,
    refetchInterval: POLL_MS,
    staleTime: POLL_MS / 2,
    retry: false,
  });
  const endsAt = data?.endsAt;
  // The song ends: ask again right away instead of waiting for the next round.
  useEffect(() => {
    if (!endsAt) return;
    const timer = window.setTimeout(() => void refetch(), Math.max(1500, endsAt - Date.now() + 1500));
    return () => window.clearTimeout(timer);
  }, [endsAt, refetch]);
  return data ?? null;
}
