import { memo, useMemo } from "react";
import type { Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { useSettings } from "@/features/settings/settings";
import { describeEvent } from "./eventModel";
import { MarkerEvent } from "./MarkerEvent";
import { VolumeEvent } from "./VolumeEvent";

const NO_WORDS: ReadonlyMap<string, Emote> = new Map();

/**
 * An event of the stream in chat (a sub, a gift, Kicks, a reward, a raid), in the style the viewer picked. The minimal
 * style is drawn by each kind's own row; a raid has no minimal form, so it takes the volume scale there.
 */
export const EventRow = memo(function EventRow({
  message,
  showTimestamp,
  words = NO_WORDS,
}: {
  message: ChatMessage;
  showTimestamp: boolean;
  words?: ReadonlyMap<string, Emote>;
}) {
  const style = useSettings((s) => s.eventStyle);
  const model = useMemo(() => describeEvent(message), [message]);
  if (!model) return null;
  return style === "marker" ? (
    <MarkerEvent model={model} message={message} showTimestamp={showTimestamp} words={words} />
  ) : (
    <VolumeEvent model={model} message={message} showTimestamp={showTimestamp} words={words} />
  );
});
