import { cn } from "@/lib/cn";

/** Loading placeholder with a slow, low-contrast shimmer. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block rounded-md bg-raised bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.04),transparent)] bg-[length:200%_100%] motion-safe:animate-[shimmer_1.6s_ease-in-out_infinite]",
        className,
      )}
    />
  );
}
