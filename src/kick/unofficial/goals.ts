/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug}/goals — the streamer's goals
 * (followers, subscriptions, KICKs) with their progress, as the bar over
 * Kick's chat shows them. Public.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { parseKickDate } from "./channelMedia";

export type GoalType = "followers" | "subscriptions" | "kicks";

export interface ChannelGoal {
  id: string;
  type: GoalType;
  current: number;
  target: number;
  /** ms since epoch; null for goals without a deadline. */
  endsAt: number | null;
}

const GoalSchema = z.object({
  id: z.string(),
  type: z.enum(["followers", "subscriptions", "kicks"]),
  status: z.string(),
  current_value: z.number(),
  target_value: z.number().positive(),
  end_date: z.string().nullish(),
});

/** Active goals only; finished or cancelled ones, unknown types and malformed entries are skipped. */
export function parseGoals(raw: unknown): ChannelGoal[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const g = GoalSchema.safeParse(item).data;
    if (!g || g.status !== "active") return [];
    return [{ id: g.id, type: g.type, current: g.current_value, target: g.target_value, endsAt: parseKickDate(g.end_date) }];
  });
}

/**
 * The goals after a realtime goal event (the goal itself): an active one is added or updated in place,
 * anything else (reached, cancelled) leaves the list. Unreadable events change nothing.
 */
export function applyGoalEvent(goals: ChannelGoal[] | undefined, raw: unknown): ChannelGoal[] | undefined {
  const id = z.object({ id: z.string() }).safeParse(raw).data?.id;
  if (!id) return goals;
  const [goal] = parseGoals([raw]);
  const rest = (goals ?? []).filter((g) => g.id !== id);
  if (!goal) return goals ? rest : goals;
  const at = goals?.findIndex((g) => g.id === id) ?? -1;
  return at < 0 ? [...rest, goal] : goals!.map((g) => (g.id === id ? goal : g));
}

export async function getChannelGoals(slug: string): Promise<ChannelGoal[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/goals`, query: [], body: null, auth: "auto" },
  });
  return parseGoals(raw);
}
