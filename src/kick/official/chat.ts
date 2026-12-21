import { z } from "zod";
import { official } from "./request";

/** Kick's documented limit: 500 user-perceived characters and at most 2048 UTF-8 bytes. */
const CHAT_MESSAGE_MAX_GRAPHEMES = 500;
const CHAT_MESSAGE_MAX_BYTES = 2048;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const encoder = new TextEncoder();

export function chatMessageFits(content: string): boolean {
  let graphemes = 0;
  for (const _segment of segmenter.segment(content)) {
    graphemes += 1;
    if (graphemes > CHAT_MESSAGE_MAX_GRAPHEMES) return false;
  }
  return encoder.encode(content).length <= CHAT_MESSAGE_MAX_BYTES;
}

// The response shape differs between doc revisions; success is all we need.
const ResponseSchema = z.unknown();

/** With `replyToMessageId`, the message is a reply shown with a quote of the original. */
export async function sendChatMessage(broadcasterUserId: number, content: string, replyToMessageId?: string): Promise<void> {
  await official("/public/v1/chat", ResponseSchema, {
    method: "POST",
    auth: "user",
    body: {
      type: "user",
      broadcaster_user_id: broadcasterUserId,
      content,
      ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
    },
  });
}
