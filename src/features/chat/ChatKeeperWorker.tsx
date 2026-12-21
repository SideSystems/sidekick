import { useEffect } from "react";
import { useSession } from "@/features/auth/session";
import { useSettings } from "@/features/settings/settings";
import { addressesUser } from "@/kick/emotes";
import { useChatPopout } from "./chatPopout";
import { playSound } from "./chatSounds";
import { useChat } from "./useChat";
import { registerKeptBuffer, setKeptMentions, unregisterKeptBuffer } from "./chatKeeperStore";

export function ChatKeeperWorker({ slug, behind }: { slug: string; behind: boolean }) {
  // A popped-out chat has a window and a socket of its own.
  const poppedOut = useChatPopout((s) => s.slug === slug.toLowerCase());
  const { buffer } = useChat(slug, !poppedOut);
  const me = useSession((s) => s.user?.name ?? null);
  useEffect(() => {
    if (!buffer) return;
    registerKeptBuffer(slug, buffer);
    return () => unregisterKeptBuffer(slug);
  }, [slug, buffer]);

  useEffect(() => {
    if (!behind) return setKeptMentions(slug, 0);
    const mine = me?.toLowerCase();
    if (!buffer || !mine) return;
    let last = buffer.getSnapshot().received;
    return buffer.subscribe(() => {
      const snapshot = buffer.getSnapshot();
      const fresh = snapshot.received - last;
      last = snapshot.received;
      if (fresh <= 0) return;
      let mentions = 0;
      for (const message of snapshot.messages.slice(-fresh)) {
        if (message.sender.username.toLowerCase() !== mine && addressesUser(message, mine)) mentions += 1;
      }
      if (mentions === 0) return;
      setKeptMentions(slug, (prev) => prev + mentions);
      const settings = useSettings.getState();
      if (settings.mentionSound) playSound(settings.mentionSoundId, settings.mentionVolume);
    });
  }, [slug, behind, buffer, me]);
  // A chat let go takes its count with it.
  useEffect(() => () => setKeptMentions(slug, 0), [slug]);
  return null;
}
