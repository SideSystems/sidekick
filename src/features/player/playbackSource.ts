import { useQuery } from "@tanstack/react-query";
import { parseChannelKey } from "@/lib/channelKey";
import { KICK_OFFLINE_POLL_MS, webChannelQuery } from "@/features/channel/useWebChannel";
import { getTwitchUsers } from "@/platforms/twitch/live";
import { twitchGql } from "@/platforms/twitch/gql";

const OFFLINE_POLL_MS = 10_000;

/**
 * Which Twitch player the token is asked for. "site" (twitch.tv's own) gets stitched ads; "embed" and "popout" came back
 * ad-free in 1080p in a 9-minute test on 10 top channels (2026-12-02). "popout" is the backup when "embed" carries an ad.
 */
export type TwitchPlayerType = "embed" | "popout";

const tokenQuery = (playerType: TwitchPlayerType) => `query PlaybackAccessToken($login: String!) {
  streamPlaybackAccessToken(channelName: $login, params: { platform: "web", playerBackend: "mediaplayer", playerType: "${playerType}" }) { value signature }
}`;

/** The live master playlist (Usher) URL, or null without a token. Asked from the webview: GQL answers the native client with empty `data`. */
export async function twitchPlaybackUrl(login: string, playerType: TwitchPlayerType = "embed"): Promise<string | null> {
  const raw = (await twitchGql(tokenQuery(playerType), { login })) as {
    data?: { streamPlaybackAccessToken?: { value?: string; signature?: string } | null };
  };
  const token = raw.data?.streamPlaybackAccessToken;
  if (!token?.value || !token.signature) return null;
  const params = new URLSearchParams({
    sig: token.signature,
    token: token.value,
    allow_source: "true",
    allow_audio_only: "true",
    p: String(Math.floor(Math.random() * 10_000_000)),
    player_backend: "mediaplayer",
    fast_bread: "true",
  });
  return `https://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(login.toLowerCase())}.m3u8?${params}`;
}

/**
 * A Twitch player's `onAd`: reports the ad and, the first time the "embed" playlist carries one, loads the "popout" playlist
 * instead. The new playlist reports only an ad that starts in it, so the ad flag is cleared on the switch.
 */
export function twitchAdHandler(login: string, setAd: (playing: boolean) => void, load: (url: string) => void, alive: () => boolean) {
  let triedPopout = false;
  return (playing: boolean) => {
    setAd(playing);
    if (!playing || triedPopout) return;
    triedPopout = true;
    void twitchPlaybackUrl(login, "popout")
      .then((url) => {
        if (!url || !alive()) return;
        load(url);
        setAd(false);
      })
      .catch(() => undefined);
  };
}

export interface PlaybackState {
  live: boolean;
  playbackUrl: string | null;
}

export interface PlaybackSource {
  data: PlaybackState | null | undefined;
  refetch(): Promise<{ data?: PlaybackState | null }>;
}

/** Twitch hands out a playback token for an offline channel too (its playlist then 404s), so whether it is live comes from GQL. */
export async function twitchPlayback(login: string): Promise<PlaybackState> {
  const { streams } = await getTwitchUsers([login]);
  if (streams.length === 0) return { live: false, playbackUrl: null };
  const url = await twitchPlaybackUrl(login);
  return { live: url !== null, playbackUrl: url };
}

/**
 * Where a channel's live stream plays from, for any platform (takes a channel key). Kick reads the website's channel (shared with
 * its page and chat); Twitch asks for a fresh playback token. Both poll while offline, so playback starts with the stream.
 */
export function usePlaybackSource(key: string): PlaybackSource {
  const { platform, slug } = parseChannelKey(key);
  const kick = useQuery({
    ...webChannelQuery(slug),
    enabled: platform === "kick",
    refetchInterval: (query) => (query.state.data?.live === false ? KICK_OFFLINE_POLL_MS : false),
  });
  const twitch = useQuery({
    queryKey: ["twitch-playback", slug],
    queryFn: () => twitchPlayback(slug),
    enabled: platform === "twitch",
    // The token in the URL expires; a reload always asks for a new one.
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.live === false ? OFFLINE_POLL_MS : false),
  });
  return platform === "twitch" ? { data: twitch.data, refetch: twitch.refetch } : { data: kick.data, refetch: kick.refetch };
}
