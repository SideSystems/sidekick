/**
 * UNDOCUMENTED: web.kick.com/api/v1/chat/{channel id}/history — the most
 * recent messages, so chat isn't empty on opening and gaps after a reconnect
 * are filled. Public, read-only.
 */
import type { ChatMessage, PinnedMessage } from "@/kick/types";
import { call } from "@/lib/ipc";
import { parseChatHistory, parseHistoryPinned } from "./chatPayloads";

/** The history holding a message this much newer than any the socket brought means the feed went quiet while chat went on. */
const MISSED_BY_MS = 10_000;

/** The newest message time in a list, 0 for none. Kick's own clock on both sides, so the PC's clock being off doesn't matter. */
export const newestAt = (messages: readonly { createdAt: number }[]) => messages.reduce((max, m) => Math.max(max, m.createdAt), 0);

/** True when the history is ahead of what the socket brought by more than delivery jitter: the socket missed chat. */
export const feedMissedChat = (newestSeenMs: number, historyNewestMs: number) =>
  newestSeenMs > 0 && historyNewestMs - newestSeenMs > MISSED_BY_MS;

/** The few seconds of chat that began in the five-second slot holding `atMs`, oldest first: what a recording's chat is made of. */
export async function getChatHistoryAt(channelId: number, atMs: number): Promise<ChatMessage[]> {
  const startTime = `${new Date(atMs).toISOString().slice(0, 19)}Z`;
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: `/api/v1/chat/${channelId}/history`,
      query: [["start_time", startTime]],
      body: null,
      auth: "auto",
    },
  });
  return parseChatHistory(raw).reverse();
}

/**
 * How old a cached history answer may be when the socket has just subscribed. On opening, the fetch made a moment ago is reused (one
 * request, not two); after a reconnect the gap to fill is newer than any cached answer, so it is always fetched afresh.
 */
export const historyShareMs = (firstConnect: boolean) => (firstConnect ? 1_500 : 0);

type ChatHistory = { messages: ChatMessage[]; pinned: PinnedMessage | null | undefined };
const RECENT_TTL_MS = 10_000;
const RECENT_CAP = 16;
const recent = new Map<number, { at: number; answer: Promise<ChatHistory> }>();

/**
 * Recent messages, and the pinned message (`undefined` if the response didn't say). A call within `maxAgeMs` of the last one for
 * the channel shares its answer (or its request still under way): switching channels quickly then doesn't run into Kick's 429.
 */
export function getChatHistory(channelId: number, maxAgeMs = 0): Promise<ChatHistory> {
  const now = Date.now();
  const last = recent.get(channelId);
  if (last && now - last.at < maxAgeMs) return last.answer;
  if (recent.size >= RECENT_CAP) {
    for (const [id, entry] of recent) {
      if (now - entry.at >= RECENT_TTL_MS) recent.delete(id);
    }
    if (recent.size >= RECENT_CAP) {
      const oldest = recent.keys().next().value;
      if (oldest !== undefined) recent.delete(oldest);
    }
  }
  const answer = fetchChatHistory(channelId);
  recent.set(channelId, { at: now, answer });
  const evict = () => {
    if (recent.get(channelId)?.answer === answer) recent.delete(channelId);
  };
  // A failure is not shared: the next call asks again; successful entries expire automatically so old ChatMessage[] aren't retained.
  answer.then(() => setTimeout(evict, RECENT_TTL_MS), evict);
  return answer;
}

async function fetchChatHistory(channelId: number): Promise<ChatHistory> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/chat/${channelId}/history`, query: [], body: null, auth: "auto" },
  });
  return { messages: parseChatHistory(raw), pinned: parseHistoryPinned(raw) };
}
