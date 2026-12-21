import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getChallenges, isClaimable, isDailyReward, sortChallenges, type Challenge } from "@/kick/unofficial/gamification";
import { claimWithReveal, replayReveal } from "@/features/rewards/revealStore";
import { useKickSession } from "@/features/auth/kickSession";
import { pushNotification } from "./notifications";
import { t } from "@/i18n";

/** Kick adds watch time every couple of minutes; poll about as often. */
const POLL_MS = 2 * 60_000;
/** Challenge ids already announced, so a ready reward notifies once. */
const announced = new Set<string>();

function wasAnnounced(id: string): boolean {
  if (announced.has(id)) return true;
  try {
    return localStorage.getItem(`reward-announced:${id}`) === "1";
  } catch {
    return false;
  }
}

function markAnnounced(id: string): void {
  announced.add(id);
  try {
    localStorage.setItem(`reward-announced:${id}`, "1");
  } catch {
    // Without storage it may announce again after a restart; harmless.
  }
}

/**
 * Today's daily reward (Kick's daily challenge) and any event boxes running beside it: progress, whether they're ready,
 * and claiming them. Polls while the app runs and announces each once when it's ready.
 */
export function useDailyReward() {
  const session = useKickSession((s) => s.status);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["challenges"],
    queryFn: getChallenges,
    enabled: session === "connected",
    staleTime: 60_000,
    refetchInterval: POLL_MS,
  });
  const daily = query.data?.find(isDailyReward) ?? null;
  const claimable = daily ? isClaimable(daily) : false;
  const claimed = daily ? /claimed/i.test(daily.status) : false;
  /** Event boxes beside the daily one (GTA VI every 3 h, Halloween, …), in kick.com's order. */
  const events = sortChallenges(query.data?.filter((c) => c !== daily) ?? []);
  /** What a single "claim" button opens: the daily box, or else the first ready event box. */
  const next = claimable ? daily : (events.find(isClaimable) ?? null);

  // The chest opening shows the claim and what it gave.
  const claim = useMutation({ mutationFn: (challenge: Challenge) => claimWithReveal(queryClient, challenge) });

  useEffect(() => {
    for (const c of query.data ?? []) {
      if (!isClaimable(c) || wasAnnounced(c.id)) continue;
      markAnnounced(c.id);
      const isDaily = c === daily;
      pushNotification({
        kind: "reward",
        title: isDaily ? t("Daily reward ready") : t("{name} ready", { name: c.name }),
        body: isDaily ? t("Claim it to keep your streak going.") : t("An event box is ready to open."),
        href: null,
        imageUrl: null,
        thumbnailUrl: null,
      });
    }
  }, [query.data, daily]);

  return {
    daily,
    claimable,
    claimed,
    events,
    /** Any box (daily or event) ready to open. */
    anyClaimable: next !== null,
    claimNext: () => next && claim.mutate(next),
    claimChallenge: (challenge: Challenge) => claim.mutate(challenge),
    replayChallenge: (challenge: Challenge) => replayReveal(challenge),
    progress: daily && daily.threshold > 0 ? Math.min(1, daily.progress / daily.threshold) : claimed ? 1 : 0,
    claim: () => daily && claim.mutate(daily),
    /** Today's prize again, once claimed. */
    replay: () => daily && replayReveal(daily),
    claiming: claim.isPending,
    claimError: claim.error,
    /** Fresh numbers now (opening the popover). */
    refresh: () => {
      void query.refetch();
      void queryClient.invalidateQueries({ queryKey: ["streak"] });
    },
    refreshing: query.isFetching,
  };
}
