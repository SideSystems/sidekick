import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { useSettings } from "@/features/settings/settings";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { isActiveCampaign } from "@/kick/unofficial/drops";
import { parseChannelKey } from "@/lib/channelKey";
import { platform } from "@/lib/platform";
import { useTwitchChannel, type TwitchChannel } from "@/platforms/twitch/channel";
import { getTwitchChannelDrops } from "@/platforms/twitch/drops";
import { useTwitchSession } from "@/platforms/twitch/session";
import { collectDrops, useDropCollecting } from "@/platforms/twitch/web";

/** Flicking through channels must not load twitch.tv for each. */
const SETTLE_MS = 5_000;
const RETRY_MS = 60_000;

/** The drops campaigns of a Twitch channel; empty while it is null. */
export function useTwitchChannelDrops(login: string | null) {
  return useQuery({
    queryKey: ["twitch-drops", "channel", login],
    queryFn: () => getTwitchChannelDrops(login as string),
    enabled: login !== null,
    staleTime: 5 * 60_000,
    // A campaign may start while the stream is on.
    refetchInterval: 5 * 60_000,
  }).data;
}

/** Collects drops for the Twitch stream in the app's player, on its page or minimised, only while it really plays. */
export function TwitchDropCollector() {
  const slug = usePlayerDock((s) => s.slug);
  const channel = slug ? parseChannelKey(slug) : null;
  const watched = channel?.platform === "twitch" && platform !== "linux" ? channel.slug : null;
  const playing = usePlaying();
  const enabled = useSettings((s) => s.twitchDrops);
  const hasDrops = useTwitchChannelDrops(watched)?.some((c) => isActiveCampaign(c)) ?? false;
  const account = useTwitchSession((s) => (s.phase === "signed-in" ? s.userId : null));
  const signedOut = useDropCollecting((s) => s.signedOut);
  const warned = useDropCollecting((s) => s.warning !== null && s.warning.login === watched);
  const login = enabled && playing && hasDrops && !signedOut && !warned ? watched : null;

  // Keeps the stream's content labels current away from its page too.
  useTwitchChannel(watched ?? "");
  const queryClient = useQueryClient();

  // Signing in to Twitch signs its pages in too.
  useEffect(() => useDropCollecting.setState({ signedOut: false }), [account]);

  useEffect(() => {
    if (login === null) return void collectDrops(null);
    let stopped = false;
    let timer = setTimeout(start, SETTLE_MS);
    async function start() {
      const stream = queryClient.getQueryData<TwitchChannel | null>(["twitch-channel", login])?.stream;
      const ok = await collectDrops(login, stream ? (stream.contentWarnings ?? []) : undefined);
      if (!ok && !stopped) timer = setTimeout(start, RETRY_MS);
    }
    // Also when the app hides into the tray, which unmounts this.
    return () => {
      stopped = true;
      clearTimeout(timer);
      void collectDrops(null);
    };
  }, [login, account, queryClient]);

  return null;
}

function usePlaying(): boolean {
  const video = usePlaybackStats((s) => s.video);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const sync = () => setPlaying(video !== null && !video.paused);
    sync();
    video?.addEventListener("play", sync);
    video?.addEventListener("pause", sync);
    return () => {
      video?.removeEventListener("play", sync);
      video?.removeEventListener("pause", sync);
    };
  }, [video]);
  return playing;
}
