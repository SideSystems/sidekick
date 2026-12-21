/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{channel id}/users/{user id}/messages?cursor= — everything one chatter wrote in a
 * channel, newest page first, which kick.com shows a moderator (its unban requests list a banned chatter's chat log this way).
 * It needs the website session. The shape was read from kick.com's code (`data.messages[]` with the text in `content`, and
 * `data.cursor` for the next page), not from a live answer, so it is read leniently: a message it cannot read is skipped, and
 * `describeShape` says what Kick sent (field names only) for the log.
 */
import { z } from "zod";
import type { MessagePart } from "@/kick/types";
import { call } from "@/lib/ipc";
import { parseContent } from "./chatPayloads";

export interface LoggedMessage {
  id: string;
  /** ms since epoch; null when Kick did not say. */
  createdAt: number | null;
  parts: MessagePart[];
}

export interface UserMessagesPage {
  messages: LoggedMessage[];
  /** What to ask for next; null when this was the last page. */
  cursor: string | null;
}

/** Where a first request starts, as kick.com's own does. */
export const FIRST_CURSOR = "0";

const Item = z.object({
  id: z.union([z.string(), z.number()]),
  content: z.string(),
  created_at: z.string().nullish(),
});

function time(value: string | null | undefined): number | null {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

/** The page as the app uses it. Messages that cannot be read are left out; the count of those goes to the log. */
export function parseUserMessages(raw: unknown): UserMessagesPage & { skipped: number } {
  const data = typeof raw === "object" && raw !== null && "data" in raw ? (raw as { data: unknown }).data : null;
  const list = typeof data === "object" && data !== null && "messages" in data ? (data as { messages: unknown }).messages : null;
  const items = Array.isArray(list) ? list : [];
  const messages: LoggedMessage[] = [];
  let skipped = 0;
  for (const item of items) {
    const parsed = Item.safeParse(item);
    if (!parsed.success) {
      skipped += 1;
      continue;
    }
    const { id, content, created_at } = parsed.data;
    messages.push({ id: String(id), createdAt: time(created_at), parts: parseContent(content) });
  }
  const next = typeof data === "object" && data !== null && "cursor" in data ? (data as { cursor: unknown }).cursor : null;
  const cursor = typeof next === "string" || typeof next === "number" ? String(next) : null;
  return { messages, cursor: cursor && cursor !== "0" ? cursor : null, skipped };
}

/** The field names Kick sent, never the text: for a report when the shape is not what was expected. */
export function describeShape(raw: unknown): string {
  const keys = (value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value).join(",") : typeof value;
  const data = typeof raw === "object" && raw !== null && "data" in raw ? (raw as { data: unknown }).data : null;
  const list = typeof data === "object" && data !== null && "messages" in data ? (data as { messages: unknown }).messages : null;
  return `top=[${keys(raw)}] data=[${keys(data)}] messages=${Array.isArray(list) ? `${list.length} of [${keys(list[0])}]` : typeof list}`;
}

export async function getUserMessages(
  channelId: number,
  userId: number,
  cursor: string = FIRST_CURSOR,
): Promise<UserMessagesPage & { skipped: number; shape: string }> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "GET",
      path: `/api/v2/channels/${channelId}/users/${userId}/messages`,
      query: [["cursor", cursor]],
      body: null,
      auth: "user",
    },
  });
  return { ...parseUserMessages(raw), shape: describeShape(raw) };
}
