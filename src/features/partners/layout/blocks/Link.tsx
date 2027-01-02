import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import { isDiscordInvite, safeHost } from "../links";
import type { BlockOf } from "../schema";
import { Arrow, Out, Sheet, Watermark, type BlockContext } from "./parts";

/** One link, or the invite to the partner's Discord. */
export function LinkBlock({ block, ctx }: { block: BlockOf<"link"> | BlockOf<"discord">; ctx: BlockContext }) {
  const discord = block.type === "discord";
  const host = discord && !isDiscordInvite(block.url) ? null : safeHost(block.url);
  const where = host ?? t("The address is missing or wrong");
  const icon = block.icon ?? (discord ? "brand:discord" : "lucide:Link");
  const url = host && block.url;
  const words = (big: boolean) => (
    <span className="min-w-0 flex-[var(--fill,1)]">
      <span className={cn("block font-semibold", big ? "line-clamp-3 text-[0.9375rem]" : "truncate")}>{block.label}</span>
      <span className={cn("block truncate text-xs", big ? "opacity-80" : "text-fog")}>{where}</span>
    </span>
  );

  if (block.look === "card")
    return (
      <Sheet className={cn("p-0", discord && "bg-[#5865f2] text-white")}>
        <Watermark className="-right-7 -bottom-8 size-36">
          <BlockIcon name={icon} />
        </Watermark>
        <Out
          url={url}
          ctx={ctx}
          className="relative flex h-full w-full flex-col [align-items:var(--ax,flex-start)] [justify-content:var(--ay,space-between)] gap-2.5 px-4.5 py-4 [text-align:var(--tx,left)]"
        >
          <span className="min-w-0 max-w-full">
            <span className="block text-xl leading-tight font-bold tracking-[-0.02em]">{block.label}</span>
            <span className={cn("text-xs", discord ? "opacity-80" : "text-fog")}>{where}</span>
          </span>
          <span
            className={cn(
              "inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full px-4 font-semibold",
              discord ? "bg-white text-[#111]" : "bg-signal text-signal-ink",
            )}
          >
            {block.cta || (discord ? t("Join") : t("Open"))}
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
          </span>
        </Out>
      </Sheet>
    );

  const solid = block.look === "button";
  return (
    <Sheet className={cn("p-0", solid && (discord ? "bg-[#5865f2] text-white" : "bg-signal text-signal-ink"))}>
      <Out
        url={url}
        ctx={ctx}
        className="flex h-full w-full [align-items:var(--ay,center)] [justify-content:var(--ax,flex-start)] gap-3 px-3.5 py-2.5 [text-align:var(--tx,left)]"
      >
        {solid ? (
          <BlockIcon name={icon} className="size-6" />
        ) : (
          <span
            className={cn(
              "grid size-[34px] shrink-0 place-items-center rounded-[11px]",
              discord ? "bg-[#5865f2] text-white" : "bg-signal text-signal-ink",
            )}
          >
            <BlockIcon name={icon} className="size-[18px]" />
          </span>
        )}
        {words(solid)}
        <Arrow
          className={cn(
            "@max-[200px]:hidden",
            solid && "bg-black/15 text-current group-hover/block:bg-black/25 group-hover/block:text-current",
          )}
        />
      </Out>
    </Sheet>
  );
}
