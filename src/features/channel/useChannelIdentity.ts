import { useChannel } from "@/features/channel/useChannel";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { parseChannelKey } from "@/lib/channelKey";
import { useTwitchChannel } from "@/platforms/twitch/channel";

/** Name, picture and user id of a channel on any platform (takes a channel key); null until known. */
export function useChannelIdentity(key: string): ChannelIdentity | null {
  const { platform, slug } = parseChannelKey(key);
  const kick = useChannel(platform === "kick" ? key : "").identity;
  const twitch = useTwitchChannel(platform === "twitch" ? slug : "").data?.identity;
  return (platform === "twitch" ? twitch : kick) ?? null;
}
