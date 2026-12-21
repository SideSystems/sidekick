import { useEffect } from "react";
import { create } from "zustand";
import type { EmoteCatalog } from "@/kick/emotes";
import type { ChannelStats } from "./channelStats";
import type { ChatBuffer } from "./chatBuffer";

interface LiveChat {
  slug: string | null;
  buffer: ChatBuffer | null;
  catalog: EmoteCatalog | null;
  stats: ChannelStats | null;
}

const EMPTY: LiveChat = { slug: null, buffer: null, catalog: null, stats: null };

/**
 * The open channel's chat, shared with the player (fullscreen overlay) and
 * the chat settings (channel stats) without a second socket.
 */
export const useLiveChat = create<LiveChat>(() => EMPTY);

export function usePublishLiveChat(slug: string, buffer: ChatBuffer | null, catalog: EmoteCatalog, stats: ChannelStats | null): void {
  useEffect(() => {
    useLiveChat.setState({ slug, buffer, catalog, stats });
  }, [slug, buffer, catalog, stats]);
  useEffect(
    () => () => {
      if (useLiveChat.getState().slug === slug) useLiveChat.setState(EMPTY);
    },
    [slug],
  );
}
