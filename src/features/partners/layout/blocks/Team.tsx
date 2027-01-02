import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Nothing, personColor, Sheet, Title } from "./parts";

export function TeamBlock({ block }: { block: BlockOf<"team"> }) {
  const cards = block.look === "cards";
  const people = block.rows.filter((row) => row.name.trim());
  return (
    <Sheet top>
      <Title block={block} fallback={t("Team")} />
      {people.length === 0 && <Nothing />}
      <ul
        className={
          cards
            ? "grid flex-[var(--tall,1)] grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2"
            : "flex flex-[var(--tall,1)] flex-col gap-1.5"
        }
      >
        {people.map((person, i) => (
          <li
            key={i}
            style={{ "--person": personColor(person.name) } as CSSProperties}
            className={cn(
              "relative min-w-0 overflow-hidden bg-raised",
              cards
                ? "flex max-h-[150px] flex-col [align-items:var(--ax,center)] gap-1.5 rounded-2xl px-2 pt-4 pb-3 [text-align:var(--tx,center)]"
                : "flex max-h-[54px] flex-[1_0_42px] items-center [justify-content:var(--ax,flex-start)] gap-3 rounded-[14px] py-1 pr-3 pl-2 @max-[230px]:max-h-none @max-[230px]:flex-wrap @max-[230px]:gap-y-0.5",
            )}
          >
            {cards && <span aria-hidden className="absolute inset-x-0 top-0 h-10 bg-(--person) opacity-30" />}
            <span
              aria-hidden
              className={cn(
                "relative grid shrink-0 place-items-center rounded-full bg-(--person) font-bold text-[#0a0a0b] uppercase",
                cards ? "size-12 text-lg" : "size-8",
              )}
            >
              {[...person.name.trim()][0]}
            </span>
            <span
              className={cn(
                "truncate",
                cards ? "max-w-full font-bold" : "min-w-0 flex-[var(--fill,1)] font-semibold @max-[230px]:basis-1/2",
              )}
            >
              {person.name}
            </span>
            {person.role && (
              <span className="max-w-full truncate rounded-full bg-[color-mix(in_srgb,var(--person)_20%,transparent)] px-2.5 py-0.5 text-2xs font-semibold text-[color-mix(in_srgb,var(--person)_62%,var(--color-paper))]">
                {person.role}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
