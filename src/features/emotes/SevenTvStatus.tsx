import { cn } from "@/lib/cn";
import type { Platform } from "@/lib/channelKey";
import { useSevenTvLive, useSevenTvSets } from "./useEmoteCatalog";
import { t } from "@/i18n";

/**
 * 7TV's state for this chat, in its header: whether the channel's and the global emote sets loaded, and whether
 * new emotes arrive live. Hidden when 7TV is off in the settings; a failed load retries on click.
 */
export function SevenTvStatus({ broadcasterUserId, platform = "kick" }: { broadcasterUserId: number | null; platform?: Platform }) {
  const { enabled, channel, global } = useSevenTvSets(broadcasterUserId, platform);
  const live = useSevenTvLive((s) => s.live);
  if (!enabled) return null;

  const failed = channel.isError || global.isError;
  const loading = !failed && (channel.isLoading || global.isLoading);
  const channelCount = channel.data?.emotes.length ?? 0;
  const globalCount = global.data?.emotes.length ?? 0;

  let dot = "bg-signal";
  let title: string;
  if (failed) {
    dot = "bg-alert";
    title = "7TV couldn't be reached. Click to try again.";
  } else if (loading) {
    dot = "animate-pulse bg-fog";
    title = "Loading 7TV emotes…";
  } else if (!channel.data) {
    dot = "bg-fog";
    title = t("This channel hasn't linked 7TV. {globalCount} global emotes.", { globalCount: globalCount });
  } else if (!live) {
    dot = "bg-amber";
    title = t("7TV: {channelCount} channel and {globalCount} global emotes. Live updates are reconnecting.", {
      channelCount: channelCount,
      globalCount: globalCount,
    });
  } else {
    title = t("7TV: {channelCount} channel and {globalCount} global emotes. New emotes appear live.", {
      channelCount: channelCount,
      globalCount: globalCount,
    });
  }

  const retry = () => {
    if (channel.isError) void channel.refetch();
    if (global.isError) void global.refetch();
  };

  return (
    <button
      type="button"
      onClick={failed ? retry : undefined}
      title={title}
      aria-label={title}
      className={cn("inline-flex items-center gap-1.5 text-2xs text-fog", failed ? "cursor-pointer hover:text-paper" : "cursor-default")}
    >
      <span className={cn("size-1.5 rounded-full", dot)} />
      {t("7TV")}
    </button>
  );
}
