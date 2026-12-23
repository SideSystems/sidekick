import { cn } from "@/lib/cn";

/** Loading placeholder with a slow, low-contrast shimmer. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        // The light is a layer that slides across: a moving background would be painted anew on every frame.
        "relative block overflow-hidden rounded-md bg-raised after:absolute after:inset-0 after:-translate-x-full after:bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.05),transparent)] motion-safe:after:animate-[shimmer_1.6s_ease-in-out_infinite]",
        className,
      )}
    />
  );
}
