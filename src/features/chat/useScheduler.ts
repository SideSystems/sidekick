import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getChannelBySlug } from "@/kick/official/channels";
import { useChatPrefs } from "./chatPrefs";
import { sendThroughComposer } from "./composerBus";
import { dueSlot } from "./scheduleSlots";

const TICK_MS = 10_000;
/** Last slot sent per message, for this app run (a slot is due for only 3 minutes anyway). */
const lastSent = new Map<string, number>();

/**
 * Sends this channel's scheduled messages on their slots while its chat is
 * open and the channel is live: nothing goes out into an offline chat. Returns
 * the last one sent, for a short notice in chat.
 */
export function useScheduler(slug: string): { text: string; at: number } | null {
  const [sent, setSent] = useState<{ text: string; at: number } | null>(null);
  // The channel's own query (the one useChannel shares), kept fresh here so a stream that ends stops the messages within a minute.
  const live = useQuery({
    queryKey: ["channel", slug],
    queryFn: () => getChannelBySlug(slug),
    staleTime: 30_000,
    refetchInterval: 60_000,
    select: (channel) => channel?.live != null,
  }).data;
  // Not known yet counts as offline.
  const liveRef = useRef(false);
  liveRef.current = live === true;

  useEffect(() => {
    const channel = slug.toLowerCase();
    const tick = () => {
      if (!liveRef.current) return;
      const now = Date.now();
      for (const message of useChatPrefs.getState().scheduled) {
        if (!message.enabled || message.channel !== channel) continue;
        const slot = dueSlot(message, lastSent.get(message.id) ?? 0, now);
        if (slot === null) continue;
        lastSent.set(message.id, slot);
        sendThroughComposer(message.text);
        setSent({ text: message.text, at: now });
        return; // One per tick: Kick gets a breather between two due in the same slot.
      }
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [slug]);

  // The notice fades after a few seconds.
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(null), 5_000);
    return () => clearTimeout(timer);
  }, [sent]);

  return sent;
}
