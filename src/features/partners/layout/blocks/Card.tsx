import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import { safeHost } from "../links";
import { darkened, inkOn, pictureBackground } from "../paint";
import type { BlockOf } from "../schema";
import { Nothing, Out, Sheet, type BlockContext } from "./parts";

/** A banner with words over it and a description: like a panel on Kick, in the partner's own look. */
export function CardBlock({ block, ctx }: { block: BlockOf<"card">; ctx: BlockContext }) {
  const { look, title, titleIcon, text, url, bg, bg2, picture, dark = 0 } = block;
  const host = url ? safeHost(url) : null;
  /** Also one whose picture viewers may not see yet. */
  const pictured = picture !== undefined || block.dark !== undefined;
  const over = look === "over";
  const alone = over || look === "only";
  // The colour that stays of a picture viewers may not see yet is as dark as the picture.
  const stops = bg ? [darkened(bg, dark), darkened(bg2 ?? bg, dark)] : null;
  const ink = block.ink ?? (stops ? inkOn(stops) : undefined);
  const style: CSSProperties = {
    ...(stops && {
      background: picture ? pictureBackground(picture, bg!, dark, block.focus) : `linear-gradient(135deg, ${stops.join(", ")})`,
    }),
    ...(ink && { color: ink }),
    ...(look === "banner" && block.height && { height: block.height, flex: "none" }),
  };
  const link = host && (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 text-xs">
      <span className="inline-flex items-center gap-1 font-semibold">
        {block.cta || t("Open")}
        <ArrowUpRight aria-hidden className="size-3.5" />
      </span>
      <span className="truncate opacity-75">{host}</span>
    </span>
  );
  return (
    <Sheet className="p-0">
      <Out
        url={host && url!}
        ctx={ctx}
        className={cn("flex h-full w-full [text-align:var(--tx,left)]", look === "side" ? "flex-row" : "flex-col")}
      >
        <span
          {...(picture && block.alt && !title && { role: "img", "aria-label": block.alt })}
          style={style}
          className={cn(
            "flex min-h-12 flex-1 flex-col [align-items:var(--ax,center)] [justify-content:var(--ay,center)] gap-1 overflow-hidden px-4 py-3 [text-align:var(--tx,center)]",
            !stops && "bg-signal text-signal-ink",
            look === "side" && "max-w-[45%]",
          )}
        >
          {(title || titleIcon) && (
            <span className="flex max-w-full items-center gap-2 text-xl leading-tight font-bold tracking-[-0.02em]">
              {titleIcon && <BlockIcon name={titleIcon} className="size-5" />}
              {title && <span className="min-w-0">{title}</span>}
            </span>
          )}
          {over && text && <span className="max-w-full whitespace-pre-line opacity-90">{text}</span>}
          {alone && link}
        </span>
        {!alone && (text || link || (!title && !pictured)) && (
          <span
            className={cn(
              "flex min-w-0 flex-col gap-2 px-4 py-3 text-mist",
              look === "side" ? "flex-1 [justify-content:var(--ay,center)]" : "shrink-0",
            )}
          >
            {text ? <span className="whitespace-pre-line">{text}</span> : !title && !pictured && <Nothing />}
            {link && <span className="text-paper">{link}</span>}
          </span>
        )}
      </Out>
    </Sheet>
  );
}
