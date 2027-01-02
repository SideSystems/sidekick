import { useEffect, useState, type CSSProperties } from "react";
import { Check, Copy, TicketPercent, X } from "lucide-react";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { getLanguage, t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import { isDay, safeHost } from "../links";
import { dayOver } from "../schedule";
import type { BlockOf } from "../schema";
import { Out, Sheet, Watermark, type BlockContext } from "./parts";

const COPIED_MS = 1600;
/** How wide the torn-off part of the ticket is. */
const STUB = 104;
/** How high the part with the code is on the big coupon. */
const FOOT = 78;

const cut = (at: string, size: number) => `radial-gradient(circle at ${at}, transparent ${size}px, #000 ${size + 0.5}px)`;
/** Notches at both ends of the tear and dots along it, cut out of the block, so whatever is behind it shows through. */
const TICKET: CSSProperties = {
  mask: `${cut(`${STUB}px 0`, 9)}, ${cut(`${STUB}px 100%`, 9)}, radial-gradient(circle at ${STUB}px 6px, transparent 1.6px, #000 2.1px) 0 0 / 100% 12px`,
  maskComposite: "intersect",
};
const LARGE: CSSProperties = {
  mask: `${cut(`0 calc(100% - ${FOOT}px)`, 11)}, ${cut(`100% calc(100% - ${FOOT}px)`, 11)}`,
  maskComposite: "intersect",
};

function CopyCode({
  code,
  ended,
  ctx,
  dark = false,
  className,
}: {
  code: string;
  ended: boolean;
  ctx: BlockContext;
  dark?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!state) return;
    const timer = setTimeout(() => setState(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const Icon = state === "copied" ? Check : state === "failed" ? X : Copy;
  const look = cn(
    "flex h-[38px] min-w-0 items-center gap-2 rounded-full pr-1 pl-4 [text-align:var(--tx,left)] transition-colors duration-200",
    dark ? "bg-ink text-paper" : "bg-raised enabled:hover:bg-hover",
    ended && "line-through opacity-50",
    className,
  );
  const content = (
    <>
      <code aria-live="polite" className="min-w-0 flex-1 truncate font-sans text-sm font-bold tracking-wider">
        {state === "failed" ? t("Could not copy") : code}
      </code>
      <span
        className={cn(
          "grid size-[30px] shrink-0 place-items-center rounded-full",
          dark ? "bg-paper text-ink" : "bg-signal text-signal-ink",
        )}
      >
        <Icon aria-hidden className="size-[15px]" />
      </span>
    </>
  );
  if (!ctx.interactive) return <div className={look}>{content}</div>;
  return (
    <button
      type="button"
      disabled={ended}
      aria-label={t("Copy the code {code}", { code })}
      title={t("Copy the code {code}", { code })}
      onClick={() =>
        navigator.clipboard.writeText(code).then(
          () => setState("copied"),
          () => setState("failed"),
        )
      }
      className={look}
    >
      {content}
    </button>
  );
}

export function CodeBlock({ block, ctx }: { block: BlockOf<"code">; ctx: BlockContext }) {
  const now = useNow();
  const { look, until } = block;
  const ended = until !== undefined && dayOver(until.day, until.tz, now);
  const host = block.url ? safeHost(block.url) : null;
  const voucher = look === "voucher";
  const long = (block.value?.length ?? 0) > 6;
  const day =
    until &&
    isDay(until.day) &&
    new Intl.DateTimeFormat(getLanguage(), { day: "numeric", month: "numeric", timeZone: "UTC" }).format(
      Date.parse(`${until.day}T00:00:00Z`),
    );
  const value = (size: string, longSize: string) =>
    block.value ? (
      <b
        className={cn(
          "min-w-0 font-extrabold",
          long ? cn("leading-tight", longSize) : cn("leading-none tracking-[-0.04em] whitespace-nowrap", size),
        )}
      >
        {block.value}
      </b>
    ) : (
      <span className="*:size-7">{block.titleIcon ? <BlockIcon name={block.titleIcon} /> : <TicketPercent aria-hidden />}</span>
    );
  const title = block.title && <h3 className="line-clamp-2 text-sm leading-tight font-semibold">{block.title}</h3>;
  /** The advertisement mark is first and never shrinks, so a narrow block cuts the rest off, not the mark. */
  const meta = (block.ad || block.url || day) && (
    <div
      className={cn(
        "flex min-w-0 [justify-content:var(--ax,flex-start)] gap-x-3 text-xs [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:-left-[9px] [&>*+*]:before:content-['·']",
        look === "line" ? "overflow-hidden whitespace-nowrap" : "flex-wrap overflow-hidden",
        look === "large" && "[justify-content:var(--ax,center)]",
        voucher ? "opacity-80" : "text-fog",
      )}
    >
      {block.ad && <span className="shrink-0">{t("Advertisement")}</span>}
      {block.url && (
        <Out
          url={host && block.url}
          ctx={ctx}
          className={cn("min-w-0 truncate text-left", host && ctx.interactive && "underline-offset-2 hover:underline")}
        >
          {host ?? t("The address is missing or wrong")}
        </Out>
      )}
      {day && <span className="shrink-0">{ended ? t("Ended") : t("Until {date}", { date: day })}</span>}
    </div>
  );
  const faded = ended && "opacity-50 grayscale";

  if (voucher)
    return (
      <Sheet className="justify-between gap-3 bg-signal px-4.5 py-4 text-signal-ink">
        <Watermark className={cn("-top-5 -right-6 size-36 rotate-[-14deg]", faded)}>
          <TicketPercent />
        </Watermark>
        <div className={cn("relative flex flex-col gap-2", faded)}>
          {value("text-[2.875rem]", "text-[1.75rem]")}
          {title}
          {meta}
        </div>
        <CopyCode code={block.code} ended={ended} ctx={ctx} dark className="relative" />
      </Sheet>
    );

  if (look === "large")
    return (
      <div className="h-full" style={LARGE}>
        <Sheet className="gap-0 p-0 text-center">
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col [align-items:var(--ax,center)] [justify-content:var(--ay,center)] px-4 pt-4.5 pb-1 text-signal",
              faded,
            )}
          >
            {value("text-[3.5rem]", "text-[2rem]")}
          </div>
          <div className="flex min-w-0 flex-col [align-items:var(--ax,center)] gap-1 px-4.5 pb-3">
            {title}
            {meta}
          </div>
          <div className="relative flex items-center px-4.5" style={{ height: FOOT }}>
            <span aria-hidden className="absolute inset-x-4.5 top-0 border-t-[3px] border-dotted border-seam-strong" />
            <CopyCode code={block.code} ended={ended} ctx={ctx} className="w-full" />
          </div>
        </Sheet>
      </div>
    );

  const line = look === "line";
  return (
    <div className="h-full" style={TICKET}>
      <Sheet className="flex-row items-stretch justify-start gap-0 p-0">
        <div
          style={{ width: STUB }}
          className={cn("flex shrink-0 items-center justify-center bg-signal p-2 text-center text-signal-ink", faded)}
        >
          {line ? value("text-[1.3125rem]", "text-[0.8125rem]") : value("text-[1.6875rem]", "text-base")}
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-1 pl-5",
            line ? "[align-items:var(--ay,center)] gap-3 pr-2.5" : "flex-col [justify-content:var(--ay,center)] gap-1 py-3 pr-3.5",
          )}
        >
          <div className={cn("min-w-0", line ? "flex-1 [&>h3]:line-clamp-1" : "flex flex-col gap-1")}>
            {title}
            {meta}
          </div>
          <CopyCode code={block.code} ended={ended} ctx={ctx} className={line ? "max-w-[50%] shrink-0" : "mt-1"} />
        </div>
      </Sheet>
    </div>
  );
}
