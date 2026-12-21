import { Fragment, useMemo } from "react";
import { encodeKickEmotes, renderMessage, type EmoteCatalog } from "@/kick/emotes";
import { parseContent } from "@/kick/unofficial/chatPayloads";
import { EmoteStack } from "./EmoteImage";

/**
 * Text as chat would show it once sent: typed Kick emote names become their
 * images, as do 7TV words and `[emote:id:name]` tokens. Used for
 * previews of messages that aren't in chat yet (copypastas).
 */
export function EmoteText({ text, catalog }: { text: string; catalog: EmoteCatalog }) {
  const parts = useMemo(() => renderMessage(parseContent(encodeKickEmotes(text, catalog.kick)), catalog.words), [text, catalog]);
  return (
    <>
      {parts.map((part, index) =>
        part.type === "text" ? <Fragment key={index}>{part.text}</Fragment> : <EmoteStack key={index} emotes={part.emotes} />,
      )}
    </>
  );
}
