import { cn } from "@/lib/cn";
import { BlockIcon } from "../BlockIcon";
import type { BlockOf } from "../schema";
import { Nothing, Sheet, Title } from "./parts";

/** A row's icon. In a list where only some rows have one, the others keep the gap, so the names line up. */
function RowIcon({ icon, gap, large = false }: { icon: string | undefined; gap: boolean; large?: boolean }) {
  const size = large ? "size-9" : "size-[30px]";
  if (!icon) return gap ? <span aria-hidden className={cn("shrink-0", size)} /> : null;
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-[10px] bg-signal-soft text-signal", size)}>
      <BlockIcon name={icon} className={large ? "size-[19px]" : undefined} />
    </span>
  );
}

export function ListBlock({ block }: { block: BlockOf<"list"> }) {
  const gap = block.rows.some((row) => row.icon);
  const { look, rows } = block;
  return (
    <Sheet top>
      <Title block={block} />
      {rows.length === 0 && <Nothing />}
      {look === "tiles" ? (
        <dl className="grid flex-[var(--tall,1)] grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
          {rows.map((row, i) => (
            <div
              key={i}
              className="flex min-w-0 items-center [justify-content:var(--ax,flex-start)] gap-3 rounded-[14px] bg-raised px-3 py-2"
            >
              <RowIcon icon={row.icon} gap={false} large />
              <div className="min-w-0">
                <dt className="text-2xs text-fog">{row.name}</dt>
                <dd className="leading-tight font-bold">{row.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      ) : look === "names" ? (
        <dl className="flex flex-col gap-2">
          {rows.map((row, i) => (
            <div
              key={i}
              className="flex min-w-0 items-center [justify-content:var(--ax,flex-start)] gap-x-2.5 gap-y-1 @max-[230px]:flex-wrap"
            >
              <RowIcon icon={row.icon} gap={gap} />
              <dt className="max-w-[60%] rounded-full bg-signal px-3 py-0.5 text-xs font-bold text-signal-ink">{row.name}</dt>
              <dd className="min-w-0 flex-[var(--fill,1)] text-mist @max-[230px]:basis-full">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <dl className="flex flex-[var(--tall,1)] flex-col divide-y divide-seam">
          {rows.map((row, i) => (
            <div key={i} className="flex min-h-[38px] min-w-0 flex-1 items-center [justify-content:var(--ax,space-between)] gap-3 py-1">
              <dt className="flex min-w-[var(--least,40%)] items-center gap-2.5 text-fog">
                <RowIcon icon={row.icon} gap={gap} />
                {row.name}
              </dt>
              <dd className="min-w-0 text-right font-semibold">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Sheet>
  );
}
