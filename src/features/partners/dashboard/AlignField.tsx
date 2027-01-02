/** Where the block's content sits, across and up and down, like in a cell of a spreadsheet. */
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { Align, Block } from "../layout/schema";
import { useDraft } from "./draft";
import { Heading, SQUARE } from "./fields";

const ACROSS = [
  ["left", "To the left", AlignLeft],
  ["center", "In the middle", AlignCenter],
  ["right", "To the right", AlignRight],
] as const;
const DOWN = [
  ["top", "To the top", AlignVerticalJustifyStart],
  ["middle", "In the middle", AlignVerticalJustifyCenter],
  ["bottom", "To the bottom", AlignVerticalJustifyEnd],
] as const;

export function AlignField({ block }: { block: Block }) {
  const set = (align: Align | undefined) => useDraft.getState().update(block.id, { align });
  const row = <K extends "x" | "y">(label: string, side: K, options: readonly (readonly [NonNullable<Align[K]>, string, LucideIcon])[]) => (
    <div role="group" aria-label={label} className="flex items-center gap-1 text-[0.8125rem] text-mist">
      <span className="flex-1">{label}</span>
      {options.map(([value, name, Icon]) => {
        const on = block.align?.[side] === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            aria-label={t(name)}
            title={t(name)}
            onClick={() => set({ ...block.align, [side]: value })}
            className={cn(SQUARE, on && "bg-signal-soft text-signal hover:bg-signal-soft hover:text-signal")}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
  return (
    <section className="flex flex-col gap-1">
      <Heading className="px-0">{t("Alignment")}</Heading>
      {row(t("Across"), "x", ACROSS)}
      {/* The words of a big clip lie on the bottom of its picture, clear of the play button. */}
      {!(block.type === "clip" && block.look === "large") && row(t("Up and down"), "y", DOWN)}
      {block.align && (
        <Button size="sm" className="self-start" onClick={() => set(undefined)}>
          {t("As the look has it")}
        </Button>
      )}
    </section>
  );
}
