import { cn } from "@/lib/cn";

/** A made-up streamer's picture in a demo: their initial on their colours. */
export function DemoFace({ from, to, initial, size }: { from: string; to: string; initial: string; size: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full text-[0.5rem] font-bold text-white", size)}
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initial}
    </span>
  );
}
