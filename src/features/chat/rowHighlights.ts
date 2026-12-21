import { useMemo } from "react";
import { useSession } from "@/features/auth/session";
import { useSettings } from "@/features/settings/settings";
import { useChatPrefs } from "./chatPrefs";
import type { RowHighlights } from "./ChatMessageRow";

/** Mention, highlight-word and friend marks, per the viewer's settings. */
export function useRowHighlights(): RowHighlights {
  const highlightMentions = useSettings((s) => s.mentionHighlight);
  const highlightWords = useSettings((s) => s.highlightWords);
  const friends = useChatPrefs((s) => s.friends);
  const friendInfo = useChatPrefs((s) => s.friendInfo);
  const friendStyle = useSettings((s) => s.friendStyle);
  const myName = useSession((s) => s.user?.name ?? null);
  return useMemo(
    () => ({ mentionName: highlightMentions ? myName : null, words: highlightWords, friends, friendInfo, friendStyle }),
    [highlightMentions, myName, highlightWords, friends, friendInfo, friendStyle],
  );
}
