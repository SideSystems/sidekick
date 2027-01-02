import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import { platformHost } from "../links";
import { inkOn } from "../paint";
import type { BlockOf } from "../schema";
import { Nothing, Out, Sheet, Title, Watermark, type BlockContext } from "./parts";
import { PLATFORM_COLOR, platformIcon, platformName } from "./platforms";

const LISTS: Record<string, string> = {
  list: "flex flex-[var(--tall,1)] flex-col gap-1.5",
  brand: "flex flex-[var(--tall,1)] flex-col gap-1.5",
  cards: "grid flex-[var(--tall,1)] grid-cols-2 gap-2",
  buttons: "flex flex-wrap [justify-content:var(--ax,flex-start)] gap-2",
  icons: "flex flex-wrap [justify-content:var(--ax,flex-start)] gap-2",
};

const BOXES: Record<string, string> = {
  list: "flex max-h-[62px] w-full flex-[1_0_46px] items-center [justify-content:var(--ax,flex-start)] gap-3 rounded-[14px] bg-raised py-1.5 pr-3 pl-1.5 hover:bg-hover",
  brand:
    "flex max-h-[62px] w-full flex-[1_0_46px] items-center [justify-content:var(--ax,flex-start)] gap-3 rounded-[14px] py-1.5 pr-3 pl-1.5 hover:brightness-110",
  cards: "flex min-h-[92px] flex-col [align-items:var(--ax,flex-start)] justify-between gap-3 rounded-2xl px-3 py-2.5 hover:brightness-110",
  buttons: "flex max-w-full items-center gap-2 rounded-full bg-raised py-1.5 pr-4 pl-1.5 hover:bg-hover",
  icons: "flex h-11 max-w-full items-center rounded-[14px] hover:brightness-110",
};

const ICONS: Record<string, string> = {
  list: "size-[34px] rounded-[11px]",
  brand: "size-[34px]",
  cards: "size-[22px]",
  buttons: "size-7 rounded-full",
  icons: "size-11",
};

export function LinksBlock({ block, ctx }: { block: BlockOf<"links">; ctx: BlockContext }) {
  const { look } = block;
  const row = look === "buttons" || look === "icons";
  const filled = look === "brand" || look === "cards" || look === "icons";
  return (
    <Sheet top={!row}>
      <Title block={block} />
      {block.rows.length === 0 && <Nothing />}
      <div className={LISTS[look]}>
        {block.rows.map((link, i) => {
          const color = link.color ?? PLATFORM_COLOR[link.platform];
          // A link with a colour of its own is that colour in every look.
          const solid = filled || link.color !== undefined;
          const host = platformHost(link.platform, link.url);
          const web = link.platform === "web";
          const name = link.label || t(platformName(link.platform));
          const where = host ?? t("The address is missing or wrong");
          const icon = link.icon ?? platformIcon(link.platform);
          const paint = color ? { backgroundColor: color, color: link.color ? inkOn([link.color]) : "#fff" } : undefined;
          return (
            <Out
              key={i}
              url={host && link.url}
              ctx={ctx}
              label={`${name} (${where})`}
              style={solid ? paint : undefined}
              className={cn(
                "relative min-w-0 overflow-hidden [text-align:var(--tx,left)] transition duration-200",
                BOXES[look],
                filled && !color && "bg-hover",
              )}
            >
              {(look === "brand" || look === "cards") && (
                <Watermark className={look === "brand" ? "-top-4 right-2.5 size-19" : "-top-3.5 -right-4.5 size-23"}>
                  <BlockIcon name={icon} />
                </Watermark>
              )}
              <span
                style={solid ? undefined : paint}
                className={cn("grid shrink-0 place-items-center", ICONS[look], !solid && !color && "bg-hover")}
              >
                <BlockIcon name={icon} className={look === "buttons" ? "size-[15px]" : look === "cards" ? "size-[22px]" : "size-[18px]"} />
              </span>
              {look === "icons" ? (
                web && <span className="truncate pr-3.5 text-xs font-semibold">{where}</span>
              ) : (
                <span
                  className={cn(
                    "relative min-w-0",
                    look === "cards" ? "w-full" : "flex-[var(--fill,1)]",
                    look === "buttons" && "flex items-baseline gap-2",
                  )}
                >
                  <span className="block truncate font-semibold">{name}</span>
                  {(look !== "buttons" || web) && (
                    <span className={cn("block truncate text-2xs", solid ? "opacity-80" : "text-fog")}>
                      {look !== "buttons" && link.note ? `${link.note} · ${where}` : where}
                    </span>
                  )}
                </span>
              )}
              {look === "list" && <ArrowUpRight aria-hidden className={cn("size-3.5 shrink-0", solid ? "opacity-80" : "text-fog")} />}
            </Out>
          );
        })}
      </div>
    </Sheet>
  );
}
