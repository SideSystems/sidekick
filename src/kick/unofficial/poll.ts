/**
 * UNDOCUMENTED: Kick chat polls — GET kick.com/api/v2/channels/{slug}/polls
 * (the current poll; with the website session it says how you voted),
 * POST …/polls/vote {"id": option} and the chatroom's PollUpdateEvent /
 * PollDeleteEvent. Starting and ending polls is for moderators, not us.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import type { ChatPoll } from "@/kick/types";

const PollSchema = z.object({
  title: z.string(),
  options: z.array(z.object({ id: z.number(), label: z.string(), votes: z.number().nullish() })),
  duration: z.number().nullish(),
  remaining: z.number().nullish(),
  result_display_duration: z.number().nullish(),
  has_voted: z.boolean().nullish(),
  voted_option_id: z.number().nullish(),
});

/** The poll in Kick's shape (the `poll` object of the API and of the realtime event), or null. */
export function parsePoll(raw: unknown, now: number = Date.now()): ChatPoll | null {
  const parsed = PollSchema.safeParse(raw);
  if (!parsed.success || parsed.data.options.length === 0) return null;
  const p = parsed.data;
  const endsAt = now + Math.max(0, p.remaining ?? 0) * 1000;
  return {
    title: p.title,
    options: p.options.map((o) => ({ id: o.id, label: o.label, votes: o.votes ?? 0 })),
    endsAt,
    resultsUntil: endsAt + Math.max(0, p.result_display_duration ?? 15) * 1000,
    durationMs: p.duration && p.duration > 0 ? p.duration * 1000 : null,
    hasVoted: p.has_voted ?? false,
    votedOptionId: p.voted_option_id ?? null,
  };
}

/** `{ data: { poll } }` from the API; no poll running is a 404 or an empty `poll`. */
export async function getPoll(slug: string): Promise<ChatPoll | null> {
  try {
    const raw = await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/polls`, query: [], body: null, auth: "auto" },
    });
    const poll = typeof raw === "object" && raw !== null && "data" in raw ? (raw.data as { poll?: unknown } | null)?.poll : undefined;
    return parsePoll(poll);
  } catch {
    return null;
  }
}

export async function votePoll(slug: string, optionId: number): Promise<void> {
  await call("kick_request", {
    request: { api: "web", method: "POST", path: `/api/v2/channels/${slug}/polls/vote`, query: [], body: { id: optionId }, auth: "user" },
  });
}
