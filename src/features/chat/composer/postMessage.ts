import { toKickError } from "@/kick/errors";
import { sendChatMessage } from "@/kick/official/chat";
import { sendChatViaWebsite, type WebReply } from "@/kick/unofficial/chatSend";
import { logInfo } from "@/lib/logger";

export interface OutgoingMessage {
  slug: string;
  broadcasterUserId: number;
  /** Already encoded for Kick. */
  content: string;
  replyToId?: string;
  /** The chatroom, for the website's own route; null when that route cannot take this message. */
  websiteRoom: number | null;
  webReply?: WebReply;
}

/** Sends once. Moves on to the public API only when kick.com refused the session or the route. */
export async function postMessage({ slug, broadcasterUserId, content, replyToId, websiteRoom, webReply }: OutgoingMessage): Promise<void> {
  if (websiteRoom !== null) {
    try {
      return await sendChatViaWebsite(websiteRoom, content, webReply);
    } catch (refused) {
      // Only a session or route problem moves on to the public API; any other answer (slow mode, a ban) is the real one, and
      // sending again could post the message twice.
      const refusal = toKickError(refused);
      if (refusal.kind !== "http" || ![401, 403, 404, 419].includes(refusal.status ?? 0)) throw refused;
      logInfo(`chat send: kick.com refused (${refusal.status}), sent through the public API instead (${slug})`);
    }
  }
  await sendChatMessage(broadcasterUserId, content, replyToId);
}
