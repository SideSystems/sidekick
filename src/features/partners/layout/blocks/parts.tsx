/** What the blocks are put together from. Colours are the theme's own; the only fixed ones are those of brands and people. */
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { openExternal } from "@/lib/open";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import type { Paint } from "../paint";
import type { Block } from "../schema";

export interface BlockContext {
  slug: string;
  live: boolean;
  /** From `blerp.com/x/<name>`; null guesses it from the channel's name. */
  blerpName: string | null;
  /** Off in the dashboard, where a click selects the block. */
  interactive: boolean;
}

/** How the partner coloured the block; the variables are on the element around it (`paintProps`). */
export const PaintContext = createContext<Pick<Paint, "background" | "radius"> | null>(null);

/**
 * The flat sheet a block is drawn on. `top`: its content starts at the top, or else is centred. `tint` is a colour over the background
 * the partner chose; without one the sheet has the colour from its class.
 */
export function Sheet({
  top = false,
  tint,
  className,
  children,
}: {
  top?: boolean;
  tint?: string;
  className?: string;
  children: ReactNode;
}) {
  const { background, radius } = useContext(PaintContext) ?? {};
  return (
    <div
      style={{
        borderRadius: radius,
        ...(background && {
          background: tint ? `linear-gradient(${tint}, ${tint}), ${background}` : background,
          color: "var(--color-paper)",
        }),
      }}
      className={cn(
        "group/block @container relative flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-2xl bg-graphite px-3.5 py-2.5 text-left text-[0.8125rem] text-paper [overflow-wrap:anywhere]",
        top ? "justify-start py-3" : "justify-center",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The block's heading with its icon, or `fallback` when the partner wrote none; `aside` is at its right end. */
export function Title({ block, fallback, aside, className }: { block: Block; fallback?: string; aside?: ReactNode; className?: string }) {
  const text = block.title || fallback;
  if (!text && !block.titleIcon && !aside) return null;
  return (
    <h3 className={cn("flex min-w-0 items-center gap-2 text-sm font-semibold", className)}>
      {block.titleIcon && <BlockIcon name={block.titleIcon} className="text-signal" />}
      <span className="min-w-0 flex-1">{text}</span>
      {aside}
    </h3>
  );
}

/** A large faded icon cut off by the corner of its card. */
export function Watermark({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span aria-hidden className={cn("pointer-events-none absolute opacity-15 [&>*]:size-full", className)}>
      {children}
    </span>
  );
}

/** Something that leads out of the app: a button that opens `url`, or a plain box in the dashboard and for an address nobody should open. */
export function Out({
  url,
  ctx,
  label,
  className,
  style,
  children,
}: {
  url: string | null;
  ctx: BlockContext;
  label?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  if (!ctx.interactive || !url)
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  return (
    <button
      type="button"
      title={url}
      aria-label={label}
      onClick={() => void openExternal(url).catch(() => {})}
      className={className}
      style={style}
    >
      {children}
    </button>
  );
}

export function Arrow({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full bg-raised text-mist transition-colors duration-200 group-hover/block:bg-signal group-hover/block:text-signal-ink",
        className,
      )}
    >
      <ArrowUpRight className="size-3.5" />
    </span>
  );
}

const PEOPLE = ["#f2a65a", "#6fb7ff", "#c58bff", "#7ee0a1", "#ff8fa3", "#ffd166"];

/** A colour a name keeps. */
export function personColor(name: string): string {
  let sum = 0;
  for (const char of name) sum += char.codePointAt(0) ?? 0;
  return PEOPLE[sum % PEOPLE.length]!;
}

/** What stands in a block that has nothing to show yet; only the dashboard draws such a block. */
export function Nothing() {
  return <span className="text-xs text-fog">{t("Nothing here yet")}</span>;
}
