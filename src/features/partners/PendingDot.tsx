import { cn } from "@/lib/cn";
import { tn } from "@/i18n";
import { usePartnerMe } from "./partners";

/** For admins: how many partner applications wait, as a green dot. Nothing for everyone else. */
export function PendingDot({ className }: { className?: string }) {
  const count = usePartnerMe().data?.pendingCount ?? 0;
  if (count === 0) return null;
  return (
    <span
      role="status"
      aria-label={tn(count, "{count} partner application waits", "{count} partner applications wait")}
      className={cn(
        "grid min-w-4 place-items-center rounded-full bg-signal px-1 text-[0.625rem] leading-4 font-bold text-ink tabular",
        className,
      )}
    >
      {count}
    </span>
  );
}
