import type { ChatMessage } from "@/kick/types";

export interface Thread {
  rootId: string;
  /** Null when the first message is older than what chat still holds. */
  root: ChatMessage | null;
  /** Quote of the first message, from the earliest reply, when `root` is gone. */
  rootQuote: { username: string; text: string } | null;
  /** Every message answering the root or another reply, oldest first. */
  replies: ChatMessage[];
}

/**
 * Follows reply links up to the first message of a conversation. A reply to a
 * reply belongs to the same thread; ids of messages chat no longer holds still
 * link, because each reply carries its parent's id.
 */
export function rootIdOf(message: ChatMessage, byId: ReadonlyMap<string, ChatMessage>): string {
  let id = message.id;
  let parentId = message.replyTo?.id ?? null;
  const seen = new Set<string>([id]);
  while (parentId && !seen.has(parentId)) {
    id = parentId;
    seen.add(id);
    parentId = byId.get(id)?.replyTo?.id ?? null;
  }
  return id;
}

/** The thread `messageId` is part of (as the first message or a reply). */
export function threadOf(messages: readonly ChatMessage[], messageId: string): Thread | null {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const start = byId.get(messageId);
  if (!start) return null;
  const rootId = rootIdOf(start, byId);
  const replies = messages.filter((m) => m.id !== rootId && m.replyTo?.id && rootIdOf(m, byId) === rootId);
  const root = byId.get(rootId) ?? null;
  const first = replies.find((m) => m.replyTo?.id === rootId)?.replyTo;
  return { rootId, root, rootQuote: root || !first ? null : { username: first.username, text: first.text }, replies };
}

/** Number of replies per thread root, for the "N replies" link on messages. */
export function replyCounts(messages: readonly ChatMessage[]): Map<string, number> {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const counts = new Map<string, number>();
  for (const m of messages) {
    if (!m.replyTo?.id) continue;
    const root = rootIdOf(m, byId);
    counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  return counts;
}
