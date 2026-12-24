import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/features/auth/session";
import { CHANNEL_REFRESH_MS, channelQuery } from "@/features/channel/useChannel";
import { parseChannelKey } from "@/lib/channelKey";
import { useTwitchChannel } from "@/platforms/twitch/channel";

/** Whether the channel is live now, on any platform (takes a channel key), and how many watch; kept fresh while shown. */
export function useLiveNow(key: string): { viewers: number } | null {
  const { platform, slug } = parseChannelKey(key);
  const canQuery = useSession((s) => s.phase !== "booting" && s.phase !== "setup");
  const kick = useQuery({
    ...channelQuery(key),
    enabled: canQuery && platform === "kick",
    refetchInterval: CHANNEL_REFRESH_MS,
  }).data?.live;
  const twitch = useTwitchChannel(platform === "twitch" ? slug : "").data?.stream;
  return (platform === "twitch" ? twitch : kick) ?? null;
}
