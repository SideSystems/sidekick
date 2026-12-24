/** The chat of a Twitch recording (UNDOCUMENTED GQL, no sign-in), as the app's chat messages. */
import { z } from "zod";
import type { ChatMessage, MessagePart } from "@/kick/types";
import { emoteUrl, type EventContext } from "./chatEvents";
import { twitchGql } from "./gql";

const CommentSchema = z.object({
  id: z.string(),
  contentOffsetSeconds: z.number(),
  /** Null when the account is gone. */
  commenter: z.object({ id: z.string(), login: z.string(), displayName: z.string().nullish() }).nullable(),
  message: z.object({
    userColor: z.string().nullish(),
    userBadges: z.array(z.object({ setID: z.string(), version: z.string() }).nullable()).nullish(),
    fragments: z.array(z.object({ text: z.string(), emote: z.object({ emoteID: z.string() }).nullish() })).nullish(),
  }),
});
type Comment = z.infer<typeof CommentSchema>;

const AnswerSchema = z.object({
  errors: z.array(z.object({ message: z.string() })).optional(),
  data: z
    .object({
      video: z
        .object({
          comments: z
            .object({ edges: z.array(z.object({ node: CommentSchema })), pageInfo: z.object({ hasNextPage: z.boolean() }) })
            .nullable(),
        })
        .nullable(),
    })
    .nullish(),
});

const QUERY = `query VodChat($id: ID!, $offset: Int) {
  video(id: $id) {
    comments(contentOffsetSeconds: $offset) {
      edges { node {
        id contentOffsetSeconds
        commenter { id login displayName }
        message { userColor userBadges { setID version } fragments { text emote { emoteID } } }
      } }
      pageInfo { hasNextPage }
    }
  }
}`;

async function page(videoId: string, offset: number) {
  const answer = AnswerSchema.parse(await twitchGql(QUERY, { id: videoId, offset }));
  if (answer.errors?.length) throw new Error(`Twitch GQL: ${answer.errors[0]!.message}`);
  return answer.data?.video?.comments ?? null;
}

/**
 * What was said in the `spanMs` from the wall clock `fromMs`, oldest first, in a recording that began at `startedAt`. Twitch refuses
 * its cursor to anonymous callers, so the next page is asked for by the last message's second.
 * shortcut: a second with more than a page (about 50 messages) loses the rest of it; only the cursor could read that.
 */
export async function getTwitchVodChat(
  videoId: string,
  startedAt: number,
  fromMs: number,
  spanMs: number,
  ctx: EventContext,
): Promise<ChatMessage[]> {
  const from = Math.max(0, Math.ceil((fromMs - startedAt) / 1000));
  const to = (fromMs + spanMs - startedAt) / 1000;
  const found = new Map<string, Comment>();
  for (let offset = from; offset < to;) {
    const comments = await page(videoId, offset);
    const last = comments?.edges.at(-1)?.node.contentOffsetSeconds;
    if (!comments || last === undefined) break;
    // A page may begin before the second asked for.
    for (const { node } of comments.edges) {
      if (node.contentOffsetSeconds >= from && node.contentOffsetSeconds < to) found.set(node.id, node);
    }
    if (!comments.pageInfo.hasNextPage) break;
    offset = last > offset ? last : offset + 1;
  }
  return [...found.values()]
    .sort((a, b) => a.contentOffsetSeconds - b.contentOffsetSeconds)
    .flatMap((comment) => toMessage(comment, startedAt, ctx) ?? []);
}

function toMessage({ id, contentOffsetSeconds, commenter, message }: Comment, startedAt: number, ctx: EventContext): ChatMessage | null {
  if (!commenter) return null;
  return {
    id,
    // Its place in the recording, not when it was sent: a highlight is made of older moments.
    createdAt: startedAt + contentOffsetSeconds * 1000,
    sender: {
      id: Number(commenter.id) || 0,
      username: commenter.displayName || commenter.login,
      color: message.userColor || null,
      roles: [],
      badges: (message.userBadges ?? []).flatMap((b) => (b && ctx.badge(`${b.setID}/${b.version}`)) || []),
    },
    parts: (message.fragments ?? []).map(({ text, emote }): MessagePart =>
      emote ? { type: "emote", name: text, url: emoteUrl(emote.emoteID) } : { type: "text", text },
    ),
    replyTo: null,
    deleted: false,
  };
}
