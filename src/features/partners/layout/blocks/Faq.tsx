import { ChevronDown } from "lucide-react";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Nothing, Sheet, Title } from "./parts";

export function FaqBlock({ block, interactive }: { block: BlockOf<"faq">; interactive: boolean }) {
  const rows = block.rows.filter((row) => row.q);
  return (
    <Sheet top>
      <Title block={block} fallback={t("Questions")} />
      {rows.length === 0 && <Nothing />}
      <div className="flex flex-col gap-1.5">
        {rows.map((row, i) => {
          // By what it says, so that an open one stays itself when another is taken away; the number is for the very same one twice.
          const text = JSON.stringify([row.q, row.a]);
          const key = `${rows.slice(0, i).filter((r) => JSON.stringify([r.q, r.a]) === text).length} ${text}`;
          return block.look === "open" ? (
            <section key={key} className="rounded-xl bg-raised px-3 py-2">
              <h4 className="font-semibold">{row.q}</h4>
              <p className="mt-1 whitespace-pre-line text-mist">{row.a}</p>
            </section>
          ) : (
            <details key={key} className="group/faq rounded-xl bg-raised transition-colors duration-200 open:bg-hover hover:bg-hover">
              <summary
                tabIndex={interactive ? undefined : -1}
                className="flex cursor-pointer list-none items-center justify-between gap-2.5 px-3 py-2 font-semibold"
              >
                <span className="min-w-0 flex-1">{row.q}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0 text-fog transition-transform duration-200 group-open/faq:rotate-180" />
              </summary>
              <p className="px-3 pb-2.5 whitespace-pre-line text-mist">{row.a}</p>
            </details>
          );
        })}
      </div>
    </Sheet>
  );
}
