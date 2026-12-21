/**
 * UNDOCUMENTED: sending a chat message the way kick.com does, `POST /api/v2/messages/send/{chatroom id}` with the
 * website session. It is the fallback for the public chat API, which answers 403 to some accounts that kick.com
 * lets write (seen while another person in the same chat was timed out).
 */
import { call } from "@/lib/ipc";

/** The message being answered, with what kick.com sends along to quote it. */
export interface WebReply {
  messageId: string;
  /** The original message's text. */
  content: string;
  senderId: number;
  username: string;
}

export async function sendChatViaWebsite(chatroomId: number, content: string, reply?: WebReply): Promise<void> {
  const messageRef = String(Date.now());
  const body = reply
    ? {
        content,
        type: "reply",
        message_ref: messageRef,
        metadata: {
          original_message: { id: reply.messageId, content: reply.content },
          original_sender: { id: reply.senderId, username: reply.username },
        },
      }
    : { content, type: "message", message_ref: messageRef };
  await call<unknown>("kick_request", {
    request: { api: "web", method: "POST", path: `/api/v2/messages/send/${chatroomId}`, query: [], body, auth: "user" },
  });
}
