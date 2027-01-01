/**
 * UNDOCUMENTED: Kick predictions (bets with channel points) —
 * GET kick.com/api/v2/channels/{slug}/predictions/latest (with the website
 * session it includes your own bet), POST …/predictions/vote
 * {"outcome_id", "amount"} and the PredictionCreated / PredictionUpdated
 * events of the channel's `predictions-channel-{id}` socket channel.
 * Creating, locking and resolving are the streamer's, not ours.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import type { ChatPrediction, PredictionState } from "@/kick/types";

const IdSchema = z.union([z.string(), z.number()]).transform(String);

const PredictionSchema = z.object({
  id: IdSchema,
  title: z.string(),
  state: z.string(),
  created_at: z.string().nullish(),
  duration: z.number().nullish(),
  outcomes: z.array(
    z.object({
      id: IdSchema,
      title: z.string(),
      total_vote_amount: z.number().nullish(),
      return_rate: z.number().nullish(),
      top_users: z
        .array(z.object({ id: z.number(), username: z.string(), amount: z.number() }))
        .nullish()
        .catch(null),
    }),
  ),
  winning_outcome_id: IdSchema.nullish(),
});

const UserVoteSchema = z.object({ outcome_id: IdSchema, total_vote_amount: z.number().nullish(), amount: z.number().nullish() });

function toState(raw: string): PredictionState | null {
  const state = raw.toUpperCase();
  if (state === "CANCELED") return "CANCELLED";
  return state === "ACTIVE" || state === "LOCKED" || state === "RESOLVED" || state === "CANCELLED" ? state : null;
}

export function parseUserVote(raw: unknown): ChatPrediction["userVote"] {
  const parsed = UserVoteSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { outcomeId: parsed.data.outcome_id, amount: parsed.data.total_vote_amount ?? parsed.data.amount ?? 0 };
}

/** The `prediction` object of the API and of the realtime events; `userVote` is what the API adds. */
export function parsePrediction(raw: unknown, userVote: unknown = null): ChatPrediction | null {
  const parsed = PredictionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.outcomes.length < 2) return null;
  const p = parsed.data;
  const state = toState(p.state);
  if (!state) return null;
  const created = p.created_at ? Date.parse(p.created_at) : NaN;
  return {
    id: p.id,
    title: p.title,
    state,
    endsAt: Number.isFinite(created) ? created + (p.duration ?? 0) * 1000 : null,
    outcomes: p.outcomes.map((o) => ({
      id: o.id,
      title: o.title,
      amount: o.total_vote_amount ?? 0,
      returnRate: o.return_rate ?? null,
      ...(o.top_users ? { topUsers: o.top_users } : {}),
    })),
    winningOutcomeId: p.winning_outcome_id ?? null,
    userVote: parseUserVote(userVote),
    settledAt: null,
  };
}

/** `{ data: { prediction, user_vote } }`; nothing running is a 404 or an empty `prediction`. */
export async function getPrediction(slug: string): Promise<ChatPrediction | null> {
  try {
    const raw = await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/predictions/latest`, query: [], body: null, auth: "auto" },
    });
    const data =
      typeof raw === "object" && raw !== null && "data" in raw ? (raw.data as { prediction?: unknown; user_vote?: unknown } | null) : null;
    return parsePrediction(data?.prediction, data?.user_vote);
  } catch {
    return null;
  }
}

/** The smallest bet kick.com takes. */
export const MIN_BET = 10;

/** The viewer's bet after `amount` more points: Kick adds them to what is already on that outcome. */
export function addToBet(vote: ChatPrediction["userVote"], outcomeId: string, amount: number): NonNullable<ChatPrediction["userVote"]> {
  return { outcomeId, amount: (vote?.amount ?? 0) + amount };
}

/** Bets `amount` points on an outcome, on top of an earlier bet on it (the side can't change); resolves with the prediction as Kick now has it, when it sends that. */
export async function betOnPrediction(slug: string, outcomeId: string, amount: number): Promise<ChatPrediction | null> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "POST",
      path: `/api/v2/channels/${slug}/predictions/vote`,
      query: [],
      body: { outcome_id: /^\d+$/.test(outcomeId) ? Number(outcomeId) : outcomeId, amount },
      auth: "user",
    },
  });
  const data =
    typeof raw === "object" && raw !== null && "data" in raw ? (raw.data as { prediction?: unknown; user_vote?: unknown } | null) : null;
  return parsePrediction(data?.prediction, data?.user_vote);
}
