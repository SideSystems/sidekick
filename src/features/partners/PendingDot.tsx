import { cn } from "@/lib/cn";
import { tn } from "@/i18n";
import { useWaitingBackgrounds } from "@/features/supporters/BackgroundsAdmin";
import { usePartnerMe } from "./partners";
import { useWaitingPictures } from "./PicturesAdmin";

/** For admins: how many partner applications, partners' pictures and supporters' backgrounds wait, as a green dot. Nothing for everyone else. */
export function PendingDot({ className }: { className?: string }) {
  const me = usePartnerMe().data;
  const backgrounds = useWaitingBackgrounds(me?.isAdmin ?? false);
  const pictures = useWaitingPictures(me?.isAdmin ?? false);
  const count = (me?.pendingCount ?? 0) + backgrounds + pictures;
  if (count === 0) return null;
  return (
    <span
      role="status"
      aria-label={tn(count, "{count} waits for approval", "{count} wait for approval")}
      className={cn(
        "grid min-w-4 place-items-center rounded-full bg-signal px-1 text-[0.625rem] leading-4 font-bold text-ink tabular",
        className,
      )}
    >
      {count}
    </span>
  );
}
