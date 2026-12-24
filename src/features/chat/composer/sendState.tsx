import { useEffect, useState } from "react";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { useSettings } from "@/features/settings/settings";
import { rateState, type RateLimit } from "../rateLimit";
import { t } from "@/i18n";

/** "3/5 · 1.2s": messages left before Kick's rate limit; hidden while all are available. */
export function RateIndicator({ sentAt, limit }: { sentAt: readonly number[]; limit: RateLimit }) {
  const enabled = useSettings((s) => s.rateIndicator);
  const [now, setNow] = useState(() => Date.now());
  const state = rateState(sentAt, limit, now);
  const full = state.available >= limit.max;
  useEffect(() => {
    if (!enabled || full) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [enabled, full, sentAt]);
  // A new send re-renders with a stale clock; catch up at once.
  useEffect(() => setNow(Date.now()), [sentAt]);
  if (!enabled || full) return null;
  return (
    <span
      className={cn("mb-2 shrink-0 font-mono text-2xs tabular", state.available === 0 ? "text-alert" : "text-amber")}
      title={t("Messages left before Kick's rate limit")}
    >
      {state.available}/{limit.max} · {(state.rechargeMs / 1000).toFixed(1)}s
    </span>
  );
}

export function Cooldown({ until }: { until: number }) {
  const now = useNow();
  return <span className="font-mono text-2xs tabular">{Math.max(1, Math.ceil((until - now) / 1000))}s</span>;
}
