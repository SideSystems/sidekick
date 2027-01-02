import { createContext, useContext, useEffect, useMemo } from "react";
import { loadTwitchEmoteSets } from "@/platforms/twitch/emotes";
import { useTwitchScope, useTwitchSession } from "@/platforms/twitch/session";
import { EMOTES_SCOPE, loadTwitchUserEmotes } from "@/platforms/twitch/userEmotes";
import { parseChannelKey, type Platform } from "@/lib/channelKey";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { buildCatalog, EMPTY_CATALOG, type EmoteCatalog, type EmoteSet } from "@/kick/emotes";
import { applySevenTvChange, type SevenTvChange, getSevenTvChannel, getSevenTvEmoteSet, getSevenTvGlobal } from "@/kick/thirdParty/sevenTv";
import { watchSevenTvSet } from "@/kick/thirdParty/sevenTvEvents";
import { getKickEmoteSets, KICK_CHANNEL_SET_ID } from "@/kick/unofficial/kickEmotes";
import type { ChatBuffer } from "@/features/chat/chatBuffer";
import type { ChatMessage } from "@/kick/types";
import { useChannelMe } from "./useChannelMe";
import { useKickSession } from "@/features/auth/kickSession";
import { useSettings } from "@/features/settings/settings";

/** Emote sets change rarely; a long stale time keeps channel switching instant. */
const EMOTES_STALE_MS = 10 * 60_000;

let noticeCounter = 0;

/** The chat row that tells an emote of the channel was added, removed or renamed. */
function emoteChangeMessage(change: SevenTvChange): ChatMessage {
  return {
    id: `emote-change:${Date.now()}:${++noticeCounter}`,
    createdAt: Date.now(),
    sender: { id: 0, username: change.actor ?? "7TV", color: null, roles: [], badges: [] },
    parts: [],
    replyTo: null,
    deleted: false,
    emoteChange: { action: change.action, name: change.name, oldName: change.oldName, emote: change.emote, actor: change.actor },
  };
}

/** Whether the live connection to 7TV (new emotes without a reload) is up. */
export const useSevenTvLive = create<{ live: boolean }>(() => ({ live: false }));

/**
 * The channel's and the global 7TV emote sets. The catalog and the status in the chat header both call this:
 * they share one request each (TanStack dedupes by key).
 */
export function useSevenTvSets(broadcasterUserId: number | null, platform: Platform = "kick") {
  const enabled = useSettings((s) => s.emotes7tv);
  const channel = useQuery({
    queryKey: ["emotes", "7tv-channel", platform, broadcasterUserId],
    queryFn: () => getSevenTvChannel(broadcasterUserId as number, platform),
    enabled: enabled && broadcasterUserId !== null,
    staleTime: EMOTES_STALE_MS,
  });
  const global = useQuery({
    queryKey: ["emotes", "7tv-global"],
    queryFn: getSevenTvGlobal,
    enabled,
    staleTime: 60 * 60_000,
  });
  return { enabled, channel, global };
}

/** Kick's own emote sets in a channel's chat, the channel's first. */
export function useKickEmotes(slug: string, enabled = true) {
  const signedIn = useKickSession((s) => s.status === "connected");
  const me = useChannelMe(slug);
  const canUseSubs = signedIn ? me.data?.subAccess : false;
  return useQuery({
    queryKey: ["emotes", "kick", slug, canUseSubs, signedIn],
    queryFn: () => getKickEmoteSets(slug, canUseSubs ?? false),
    enabled: enabled && parseChannelKey(slug).platform === "kick" && canUseSubs !== undefined,
    staleTime: EMOTES_STALE_MS,
  });
}

/**
 * Every emote usable in a channel's chat, from all sources, loaded in
 * parallel. Each source fails independently: a missing 7TV link just means
 * fewer emotes.
 */
export function useEmoteCatalog(slug: string, broadcasterUserId: number | null, buffer: ChatBuffer | null = null): EmoteCatalog {
  const use7tv = useSettings((s) => s.emotes7tv);

  const { platform } = parseChannelKey(slug);
  const isKick = platform === "kick";
  const kick = useKickEmotes(slug);
  const { channel: channel7tv, global: global7tv } = useSevenTvSets(broadcasterUserId, platform);
  // Twitch channels: their BTTV and FFZ emotes (Kick has none of those).
  const twitchSets = useQuery({
    queryKey: ["emotes", "twitch", broadcasterUserId],
    queryFn: () => loadTwitchEmoteSets(broadcasterUserId as number),
    enabled: !isKick && broadcasterUserId !== null,
    staleTime: EMOTES_STALE_MS,
  });
  // The viewer's own Twitch emotes: subs, follower emotes and Twitch's global ones.
  const twitchUserId = useTwitchSession((s) => (s.phase === "signed-in" ? s.userId : null));
  const canReadEmotes = useTwitchScope(EMOTES_SCOPE);
  const twitchOwn = useQuery({
    queryKey: ["emotes", "twitch-own", twitchUserId, broadcasterUserId],
    queryFn: () => loadTwitchUserEmotes(twitchUserId as string, String(broadcasterUserId)),
    enabled: !isKick && broadcasterUserId !== null && twitchUserId !== null && canReadEmotes,
    staleTime: EMOTES_STALE_MS,
  });

  // The channel's 7TV set changes live (the streamer adds an emote mid-stream): apply at once, or resync directly from /emote-sets/{id}.
  const sevenTvSetId = use7tv ? channel7tv.data?.remoteId : undefined;
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!sevenTvSetId) return;
    const key = ["emotes", "7tv-channel", platform, broadcasterUserId];
    let disposed = false;
    const syncDirect = () => {
      void getSevenTvEmoteSet(sevenTvSetId)
        .then((fresh) => {
          if (!disposed && fresh) queryClient.setQueryData(key, fresh);
        })
        .catch(() => undefined);
    };
    const stop = watchSevenTvSet(
      sevenTvSetId,
      (body) => {
        // Cancel any in-flight /v3/users lookup so its lagging cache cannot overwrite this live event.
        void queryClient.cancelQueries({ queryKey: key });
        let applied: { set: EmoteSet; changes: SevenTvChange[] } | null = null;
        queryClient.setQueryData<EmoteSet | null>(key, (current) => {
          applied = current ? applySevenTvChange(current, body) : null;
          return applied ? applied.set : current;
        });
        if (!applied) {
          syncDirect();
          return;
        }
        const { changes } = applied as { set: EmoteSet; changes: SevenTvChange[] };
        for (const change of changes) buffer?.push({ type: "message", message: emoteChangeMessage(change) });
      },
      (live) => useSevenTvLive.setState({ live }),
      syncDirect,
    );
    return () => {
      disposed = true;
      stop();
      useSevenTvLive.setState({ live: false });
    };
  }, [sevenTvSetId, queryClient, broadcasterUserId, buffer, platform]);

  return useMemo(() => {
    const kickSets = kick.data ?? [];
    const own = kickSets.filter((s) => s.id === KICK_CHANNEL_SET_ID);
    const otherKick = kickSets.filter((s) => s.id !== KICK_CHANNEL_SET_ID);
    // Picker order: this channel's emotes from every source, then the rest.
    const sets: EmoteSet[] = [
      ...own,
      ...(use7tv && channel7tv.data ? [channel7tv.data] : []),
      ...(twitchSets.data ?? []),
      ...(twitchOwn.data ?? []),
      ...otherKick,
      ...(use7tv && global7tv.data ? [global7tv.data] : []),
    ];
    return sets.length || platform !== "kick" ? buildCatalog(sets, platform) : EMPTY_CATALOG;
  }, [kick.data, channel7tv.data, global7tv.data, twitchSets.data, twitchOwn.data, use7tv, platform]);
}

export const EmoteCatalogContext = createContext<EmoteCatalog>(EMPTY_CATALOG);

export function useCatalog(): EmoteCatalog {
  return useContext(EmoteCatalogContext);
}
