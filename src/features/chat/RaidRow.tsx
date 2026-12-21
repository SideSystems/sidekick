import { memo } from "react";
import type { ChatMessage } from "@/kick/types";
import { EventRow } from "./events/EventRow";

/** A raid coming in, in the picked event style. Raids have no minimal form: they are rare, and worth the space. */
export const RaidRow = memo(function RaidRow({ message, showTimestamp }: { message: ChatMessage; showTimestamp: boolean }) {
  return <EventRow message={message} showTimestamp={showTimestamp} />;
});
