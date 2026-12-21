import { useEffect, useMemo, useRef } from "react";
import type { Emote } from "@/kick/emotes";
import { ChannelStats } from "./channelStats";
import type { ChatBuffer } from "./chatBuffer";

/** Session stats for the open channel, fed every live message (history doesn't count). */
export function useChannelStats(buffer: ChatBuffer | null, words: ReadonlyMap<string, Emote>): ChannelStats | null {
  const stats = useMemo(() => (buffer ? new ChannelStats() : null), [buffer]);
  const wordsRef = useRef(words);
  wordsRef.current = words;

  useEffect(() => {
    if (!buffer || !stats) return;
    let last = buffer.getSnapshot().received;
    let seen = buffer.getSnapshot().messages;
    stats.noteRecent(seen);
    return buffer.subscribe(() => {
      const snapshot = buffer.getSnapshot();
      const fresh = snapshot.received - last;
      last = snapshot.received;
      if (fresh > 0) {
        const added = snapshot.messages.slice(-fresh);
        stats.noteRecent(added);
        for (const message of added) stats.ingest(message, wordsRef.current);
        seen = snapshot.messages;
        return;
      }
      // History lands here too (it does not count as "fresh"), so the rolling chatter count is not empty on opening.
      if (snapshot.messages !== seen) {
        seen = snapshot.messages;
        stats.noteRecent(seen);
      }
    });
  }, [buffer, stats]);

  return stats;
}
