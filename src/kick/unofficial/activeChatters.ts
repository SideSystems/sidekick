/**
 * UNDOCUMENTED: web.kick.com/api/v1/channels/{channel id}/chat/active-chatters — who is writing in chat right now
 * (kick.com caches it for a minute). Public, read-only.
 */
import { call } from "@/lib/ipc";

export const CHATTER_GROUPS = ["moderators", "vips", "ogs", "chatters", "bots"] as const;
export type ChatterGroup = (typeof CHATTER_GROUPS)[number];

export interface ActiveChatter {
  username: string;
  avatar: string | null;
}

export interface ActiveChatters {
  total: number;
  groups: Record<ChatterGroup, ActiveChatter[]>;
}

function people(value: unknown): ActiveChatter[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: { username?: unknown; profile_picture?: unknown } | null) =>
    typeof entry?.username === "string" && entry.username
      ? [{ username: entry.username, avatar: typeof entry.profile_picture === "string" ? entry.profile_picture : null }]
      : [],
  );
}

/** Who is chatting, by role. `total` is Kick's own count, or the sum of the lists when it sent none. */
export async function getActiveChatters(channelId: number): Promise<ActiveChatters> {
  const raw = await call<{ data?: Record<string, unknown> }>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: `/api/v1/channels/${channelId}/chat/active-chatters`,
      query: [],
      body: null,
      auth: "auto",
    },
  });
  const data = raw?.data ?? {};
  const groups = Object.fromEntries(CHATTER_GROUPS.map((group) => [group, people(data[group])])) as Record<ChatterGroup, ActiveChatter[]>;
  const sum = CHATTER_GROUPS.reduce((n, group) => n + groups[group].length, 0);
  return { total: typeof data.total_count === "number" && Number.isFinite(data.total_count) ? data.total_count : sum, groups };
}
