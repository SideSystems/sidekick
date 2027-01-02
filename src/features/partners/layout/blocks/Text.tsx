import { Quote } from "lucide-react";
import { cn } from "@/lib/cn";
import type { BlockOf } from "../schema";
import { Nothing, Sheet, Title, Watermark } from "./parts";

export function TextBlock({ block }: { block: BlockOf<"text"> }) {
  const banner = block.look === "banner";
  const highlight = block.look === "highlight";
  const empty = !block.title && !block.text;
  return (
    <Sheet
      top={!banner}
      tint={highlight ? "var(--color-signal-soft)" : undefined}
      className={cn(banner && "[align-items:var(--ax,center)] text-center", highlight && "bg-signal-soft px-4.5 py-4")}
    >
      {highlight && (
        <Watermark className="-top-6 -right-4 size-28 text-signal">
          <Quote />
        </Watermark>
      )}
      <Title
        block={block}
        className={banner ? "text-[2.125rem] leading-[1.1] font-bold tracking-[-0.035em]" : "text-[1.0625rem] tracking-[-0.015em]"}
      />
      {block.text && <p className={cn("relative whitespace-pre-line text-mist", banner && "text-sm")}>{block.text}</p>}
      {empty && <Nothing />}
    </Sheet>
  );
}
