/** What the blocks are put together from. Colours are the theme's own; the only fixed ones are those of brands and people. */
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { openExternal } from "@/lib/open";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import type { Paint } from "../paint";
import type { Align, Block } from "../schema";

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

export const AlignContext = createContext<Align | undefined>(undefined);

const ACROSS = { left: "flex-start", center: "center", right: "flex-end" };
const DOWN = { top: "flex-start", middle: "center", bottom: "flex-end" };

/**
 * The partner's alignment for the parts of a block: `--ax` and `--ay` place them, `--tx` the text. So that there is something to move,
 * `--fill`, `--col` and `--least` stop a text or a column from taking the rest of its row, `--tall` and `--push` a part from taking
 * the rest of the height.
 * Each part falls back to what its look has: `[justify-content:var(--ax,flex-start)]`.
 */
function alignVars({ x, y }: Align): CSSProperties {
  return {
    ...(x && { "--ax": ACROSS[x], "--tx": x, "--fill": "0 1 auto", "--col": "0 1 var(--col-w, 96px)", "--least": "0px", textAlign: x }),
    ...(y && { "--ay": DOWN[y], "--tall": "0 0 auto", "--push": "0px" }),
  } as CSSProperties;
}

/**
 * The flat sheet a block is drawn on. `top`: its content starts at the top, or else is centred. `tint` is a colour over the background
 * the partner chose; without one the sheet has the colour from its class.
 */
export function Sheet({
  top = false,
  row = false,
  tint,
  className,
  children,
}: {
  top?: boolean;
  /** Its parts are beside each other. */
  row?: boolean;
  tint?: string;
  className?: string;
  children: ReactNode;
}) {
  const { background, radius } = useContext(PaintContext) ?? {};
  const align = useContext(AlignContext) ?? {};
  return (
    <div
      style={{
        borderRadius: radius,
        ...alignVars(align),
        ...(row
          ? { ...(align.x && { justifyContent: ACROSS[align.x] }), ...(align.y && { alignItems: DOWN[align.y] }) }
          : align.y && { justifyContent: DOWN[align.y] }),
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
  const centred = useContext(AlignContext)?.x === "center" && !!aside;
  const text = block.title || fallback;
  if (!text && !block.titleIcon && !aside) return null;
  return (
    <h3 className={cn("flex min-w-0 items-center gap-2 text-sm font-semibold", className)}>
      {/* As wide as what is at the right end, so that the middle is the block's. */}
      {centred && <span className="flex-1" />}
      <span className={cn("flex min-w-0 items-center gap-2 [justify-content:var(--ax,flex-start)]", !centred && "flex-1")}>
        {block.titleIcon && <BlockIcon name={block.titleIcon} className="text-signal" />}
        <span className="min-w-0">{text}</span>
      </span>
      {centred ? <span className="flex flex-1 justify-end">{aside}</span> : aside}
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
