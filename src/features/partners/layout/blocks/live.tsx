/** What the blocks with data from Kick have in common. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useInView } from "@/features/emotes/inView";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { Sheet, type BlockContext } from "./parts";

/** Draws the block once it has come into view, so that a full page does not ask Kick for everything at once. */
export function WhenSeen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, false);
  const [seen, setSeen] = useState(inView);
  useEffect(() => {
    if (inView) setSeen(true);
  }, [inView]);
  return seen ? (
    children
  ) : (
    <div ref={ref} className="h-full min-h-14">
      <Sheet>{null}</Sheet>
    </div>
  );
}

/** Stands in for what is loading, or says that there is nothing. */
export function Blank({ loading, children }: { loading: boolean; children: string }) {
  return loading ? (
    <span className="flex flex-1 flex-col justify-center gap-2">
      <Skeleton className="h-3 w-3/4" />
      <Skeleton className="h-3 w-1/2" />
    </span>
  ) : (
    <p className="[margin-block:var(--push,auto)] py-1 [text-align:var(--tx,center)] text-fog">{children}</p>
  );
}

/** Leads to a page of the app, or does something in it; a plain box in the dashboard and with nowhere to go. */
export function Go({
  ctx,
  href,
  onClick,
  title,
  className,
  children,
}: {
  ctx: BlockContext;
  href?: string;
  onClick?(): void;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  if (!ctx.interactive || (!href && !onClick))
    return (
      <div title={title} className={className}>
        {children}
      </div>
    );
  const look = cn(className, "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-signal");
  return href ? (
    <Link href={href} title={title} className={look}>
      {children}
    </Link>
  ) : (
    <button type="button" title={title} onClick={onClick} className={look}>
      {children}
    </button>
  );
}

/** A picture with its length in the corner; the next one is tried when the first does not load. */
export function Shot({ srcs, seconds, className }: { srcs: (string | null)[]; seconds?: number; className?: string }) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const src = srcs.find((s) => s && !failed.includes(s));
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-[11px] bg-raised", className)}>
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed((before) => [...before, src])}
          className="size-full object-cover"
        />
      )}
      {seconds !== undefined && seconds > 0 && (
        <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/75 px-1.5 py-px text-2xs font-semibold text-white tabular">
          {formatDuration(seconds)}
        </span>
      )}
    </span>
  );
}
