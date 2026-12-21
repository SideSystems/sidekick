import type { ChatMessage } from "@/kick/types";
import { parseContent } from "@/kick/unofficial/chatPayloads";
import { newOptimisticId } from "./chatBuffer";
import type { ReplyTarget } from "./composerBus";

/**
 * Our own message as chat will show it once Kick echoes it back. Colour and
 * badges come from our last message in this chat, so the row doesn't change
 * look when the real one replaces it.
 */
export function optimisticMessage(
  encoded: string,
  user: { id: number; name: string },
  history: readonly ChatMessage[],
  reply: ReplyTarget | null,
): ChatMessage {
  const lastOwn = history.findLast((m) => m.sender.username.toLowerCase() === user.name.toLowerCase());
  return {
    id: newOptimisticId(),
    createdAt: Date.now(),
    sender: lastOwn?.sender ?? { id: user.id, username: user.name, color: null, roles: [], badges: [] },
    parts: parseContent(encoded),
    replyTo: reply ? { id: reply.messageId, username: reply.username, text: reply.text } : null,
    deleted: false,
    pending: true,
  };
}
