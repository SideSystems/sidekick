import { Gift } from "lucide-react";
import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { useDailyReward } from "@/features/notifications/useDailyReward";
import { t } from "@/i18n";

/**
 * Big Picture, under the chat box: the daily reward. Ready → opens the case and claims it; claimed → shows today's prize again; not
 * ready yet → how far along it is. Hidden when signed out (no daily challenge).
 */
export function DailyRewardButton() {
  const reward = useDailyReward();
  if (!reward.daily && reward.events.length === 0) return null;
  // An event box (GTA VI, Halloween, …) opens here too once the daily one is done or not ready.
  const ready = reward.anyClaimable;
  const label = ready
    ? reward.claimable
      ? t("Daily reward")
      : t("An event box is ready to open.")
    : reward.claimed
      ? t("Today's reward")
      : t("Daily reward {v1}%", { v1: Math.round(reward.progress * 100) });
  return (
    <button
      type="button"
      onClick={() => (ready ? reward.claimNext() : reward.claimed ? reward.replay() : undefined)}
      disabled={reward.claiming || (!ready && !reward.claimed)}
      aria-label={label}
      title={
        ready ? t("Claim the daily reward") : reward.claimed ? t("See today's reward again") : t("Watch more to unlock the daily reward")
      }
      className={cn(
        "relative grid size-11 shrink-0 place-items-center rounded-xl disabled:opacity-60",
        KEY_BASE,
        ready ? KEY_PRIMARY : cn(KEY_NEUTRAL, "text-mist hover:text-paper"),
      )}
    >
      <Gift className="size-5" />
      {ready && (
        <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-paper ring-2 ring-ink motion-safe:animate-[signal-pulse_1.6s_ease-in-out_infinite]" />
      )}
    </button>
  );
}
