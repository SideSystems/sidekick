/**
 * UNDOCUMENTED: POST kick.com/api/v2/chatrooms/{chatroom id}/celebrations/{id}/action, what the sub anniversary card
 * on kick.com sends. `consume` shares it in chat under the viewer's name (the message is theirs, 🎉 when empty),
 * `defer` puts it off, `dismiss` throws it away.
 */
import { call } from "@/lib/ipc";

export type CelebrationAction = { action: "consume"; message: string } | { action: "defer" } | { action: "dismiss" };

export async function answerCelebration(chatroomId: number, id: string, answer: CelebrationAction): Promise<void> {
  await call("kick_request", {
    request: {
      api: "web",
      method: "POST",
      path: `/api/v2/chatrooms/${chatroomId}/celebrations/${id}/action`,
      query: [],
      body: answer,
      auth: "user",
    },
  });
}
