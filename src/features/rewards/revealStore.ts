import { create } from "zustand";
import type { QueryClient } from "@tanstack/react-query";
import { claimChallenge, getChallenges, type Challenge, type RewardWinner } from "@/kick/unofficial/gamification";
import { describeError } from "@/kick/errors";
type Odds = Challenge["odds"];

/**
 * The daily reward's opening: "claiming" while the request runs (the chest
 * shakes), "ready" once we know what's inside (click to open), "error" when
 * claiming failed. Replaying today's reward opens straight at "ready".
 */
/** `title`: an event box's name (GTA VI, Halloween, …); null for the daily case. */
type RevealState =
  | { phase: "closed" }
  | { phase: "claiming"; odds: Odds; title: string | null }
  /**
   * `bonusMinutes`: the card was already owned, and Kick credited this much watch time toward the level instead; null when it was new.
   * `pool`: the box's own cards for the reel (Kick's `roulette`); empty → the daily case draws from all collectibles, an event
   * box from the prizes won from it.
   */
  | {
      phase: "ready";
      winner: RewardWinner;
      odds: Odds;
      bonusMinutes: number | null;
      title: string | null;
      pool: RewardWinner[];
    }
  | { phase: "error"; message: string };

/** The reel cards of each box claimed this session, so opening it again spins over the same set. */
const pools = new Map<string, RewardWinner[]>();
const titleOf = (challenge: Challenge) => (challenge.isEvent ? challenge.name : null);

const EMOTES_RECHECK_MS = 5_000;

export const useRewardReveal = create<RevealState>(() => ({ phase: "closed" }));

/** A duplicate card's watch time toward the level, as kick.com words it: "+1 h 30 min" or "+45 min". */
export function formatBonus(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `+${h > 0 ? `${h} h${m > 0 ? ` ${m} min` : ""}` : `${m} min`}`;
}

export function closeReveal(): void {
  useRewardReveal.setState({ phase: "closed" });
}

/** Opens today's reward again (already claimed). */
export function replayReveal(challenge: Challenge): void {
  if (challenge.winner)
    useRewardReveal.setState({
      phase: "ready",
      winner: challenge.winner,
      odds: challenge.odds,
      bonusMinutes: challenge.consolationMinutes,
      title: titleOf(challenge),
      pool: pools.get(challenge.id) ?? [],
    });
}

/**
 * Claims the daily reward with the chest opening on top. What was won comes
 * from the claim's answer, or from the challenge read back right after.
 */
export async function claimWithReveal(queryClient: QueryClient, challenge: Challenge): Promise<void> {
  const title = titleOf(challenge);
  useRewardReveal.setState({ phase: "claiming", odds: challenge.odds, title });
  try {
    const result = await claimChallenge(challenge.id);
    const fresh = await getChallenges().catch(() => null);
    if (fresh) queryClient.setQueryData(["challenges"], fresh);
    const claimed = fresh?.find((c) => c.id === challenge.id);
    const winner = result.winner ?? claimed?.winner ?? null;
    if (result.roulette.length > 0) pools.set(challenge.id, result.roulette);
    if (winner)
      useRewardReveal.setState({
        phase: "ready",
        winner,
        odds: challenge.odds,
        bonusMinutes: claimed?.consolationMinutes ?? null,
        title,
        pool: result.roulette,
      });
    else useRewardReveal.setState({ phase: "error", message: "Claimed — but Kick didn't say what you got. It's in your collection." });
  } catch (error) {
    useRewardReveal.setState({ phase: "error", message: describeError(error) });
    throw error;
  } finally {
    void queryClient.invalidateQueries({ queryKey: ["challenges"] });
    void queryClient.invalidateQueries({ queryKey: ["streak"] });
    void queryClient.invalidateQueries({ queryKey: ["collectibles"] });
    void queryClient.invalidateQueries({ queryKey: ["event-rewards"] });
    // A won collectible is an emote: the picker and suggestions pick it up without a reload.
    void queryClient.invalidateQueries({ queryKey: ["emotes", "kick"] });
    // Kick can still list the old emotes right after the claim: ask once more a moment later.
    setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["emotes", "kick"] }), EMOTES_RECHECK_MS);
  }
}
