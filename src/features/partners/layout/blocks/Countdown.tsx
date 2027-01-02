import { Fragment } from "react";
import { useNow } from "@/components/useNow";
import { t } from "@/i18n";
import { BlockIcon } from "../BlockIcon";
import type { BlockOf } from "../schema";
import { Sheet, Title } from "./parts";

export function CountdownBlock({ block }: { block: BlockOf<"countdown"> }) {
  const left = Math.ceil((Date.parse(block.at) - useNow()) / 1000);
  if (!(left > 0))
    return (
      <Sheet className="[align-items:var(--ax,center)] text-center">
        <Title block={block} className="text-xs text-fog" />
        <p className="text-xl font-bold tracking-[-0.02em] text-signal">{block.done || t("It's here!")}</p>
      </Sheet>
    );
  const parts = [
    [Math.floor(left / 86_400), t("days"), t("d")],
    [Math.floor(left / 3600) % 24, t("hours"), t("h")],
    [Math.floor(left / 60) % 60, t("minutes"), t("min")],
    [left % 60, t("seconds"), t("s")],
  ] as const;
  const two = (value: number) => String(value).padStart(2, "0");

  if (block.look === "line")
    return (
      <Sheet row className="flex-row flex-wrap items-center justify-between gap-x-3">
        {block.titleIcon && <BlockIcon name={block.titleIcon} className="text-signal" />}
        <h3 className="min-w-24 flex-[var(--fill,1)] text-sm font-semibold">{block.title}</h3>
        <span role="timer" className="flex flex-wrap gap-1.5">
          {parts.map(([value, , unit]) => (
            <span
              key={unit}
              className="rounded-full bg-raised px-2.5 py-1 text-2xs text-fog last:bg-signal-soft last:text-signal [&:last-child>b]:text-signal"
            >
              <b className="text-sm text-paper tabular">{two(value)}</b> {unit}
            </span>
          ))}
        </span>
      </Sheet>
    );

  const flip = block.look === "flip";
  return (
    <Sheet>
      <Title block={block} />
      <div
        role="timer"
        className={
          flip
            ? "flex [justify-content:var(--ax,flex-start)] gap-2"
            : "flex items-start [justify-content:var(--ax,flex-start)] gap-[7px] @max-[270px]:gap-1"
        }
      >
        {parts.map(([value, name], i) => (
          <Fragment key={name}>
            {!flip && i > 0 && (
              <span aria-hidden className="text-2xl leading-tight font-bold text-seam-strong">
                :
              </span>
            )}
            <span
              className={
                flip
                  ? "min-w-0 flex-[var(--col,1)] [--col-w:52px] text-center text-2xs text-fog"
                  : "group/part text-center text-2xs text-fog"
              }
            >
              {flip ? (
                <b className="relative mb-1 block overflow-hidden whitespace-nowrap rounded-xl bg-raised bg-[linear-gradient(var(--color-hover)_50%,var(--color-raised)_50%)] text-[2rem] leading-[54px] @max-[270px]:text-xl tracking-[-0.03em] text-paper tabular">
                  {two(value)}
                  <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-black/45" />
                </b>
              ) : (
                <b className="block whitespace-nowrap text-[2.0625rem] @max-[270px]:text-2xl leading-none tracking-[-0.05em] text-paper tabular group-last/part:text-signal">
                  {two(value)}
                </b>
              )}
              {name}
            </span>
          </Fragment>
        ))}
      </div>
    </Sheet>
  );
}
