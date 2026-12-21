import { useMemo } from "react";
import { parseChannelKey } from "@/lib/channelKey";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/features/auth/session";
import { channelQuery } from "./useChannel";

/** The pointer must stay this long on a link before anything is asked of Kick: a sweep over a list asks for nothing. */
const REST_MS = 400;

/** Runs `prefetch` once the pointer has rested on the link for `restMs`; leaving first cancels it. */
export function createHoverPrefetch(prefetch: () => void, restMs = REST_MS): { enter(): void; leave(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    enter() {
      clearTimeout(timer);
      timer = setTimeout(prefetch, restMs);
    },
    leave() {
      clearTimeout(timer);
    },
  };
}

/**
 * Handlers for a link to a channel: prefetches only the official API channel metadata while the pointer (or focus, in Big Picture)
 * rests on the link. Website API calls (`kick.com/api/v2/...`) wait until the channel is actually opened so hovering over lists
 * doesn't burn kick.com's stricter rate limit.
 */
export function usePrefetchChannel(slug: string) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const hover = createHoverPrefetch(() => {
      // Pre-warm the lazy ChannelPage chunk while resting on any stream link.
      void import("./ChannelPage");
      // The player too: a hover preview hands its stream over only if the page's player mounts before the park timer ends.
      void import("@/features/player/NativePlayer");
      // Kick only: a Twitch channel's page loads fast enough without it.
      if (parseChannelKey(slug).platform !== "kick") return;
      // The official API needs the app's session, as the channel page itself does.
      const { phase } = useSession.getState();
      if (phase !== "booting" && phase !== "setup") void queryClient.prefetchQuery(channelQuery(slug));
    });
    return { onPointerEnter: hover.enter, onPointerLeave: hover.leave, onFocus: hover.enter, onBlur: hover.leave };
  }, [queryClient, slug]);
}
