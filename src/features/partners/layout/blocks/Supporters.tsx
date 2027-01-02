import { useQuery } from "@tanstack/react-query";
import { Crown } from "lucide-react";
import { giftsQuery, kicksQuery } from "@/features/chat/channelQueries";
import { useWebChannel } from "@/features/channel/useWebChannel";
import type { Gifter } from "@/kick/unofficial/leaderboards";
import { cn } from "@/lib/cn";
import { getLanguage, t, tn } from "@/i18n";
import type { BlockOf } from "../schema";
import { Blank } from "./live";
import { personColor, Sheet, Title, type BlockContext } from "./parts";

const WHEN = { week: "this week", month: "this month", allTime: "all time" } as const;

function Face({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-bold text-[#0a0a0b] uppercase", className)}
      style={{ background: personColor(name) }}
    >
      {[...name][0]}
    </span>
  );
}

export function SupportersBlock({ block, ctx }: { block: BlockOf<"supporters">; ctx: BlockContext }) {
  const kicks = block.source === "kicks";
  const channelId = useWebChannel(ctx.slug).data?.channelId;
  const gifts = useQuery({ ...giftsQuery(ctx.slug), enabled: !kicks });
  const coins = useQuery({ ...kicksQuery(channelId), enabled: kicks && channelId !== undefined });
  const { data, isLoading } = kicks ? coins : gifts;
  // A board the streamer turned off on Kick is not shown here either.
  const people = data?.enabled[block.period] ? data[block.period].slice(0, block.look === "podium" ? 3 : block.count) : [];
  const amount = ({ quantity }: Gifter) =>
    kicks ? `${quantity.toLocaleString(getLanguage())} KICKs` : tn(quantity, "{count} sub", "{count} subs");
  const most = people[0]?.quantity ?? 1;
  return (
    <Sheet top>
      <Title
        block={block}
        fallback={kicks ? t("Top KICKs gifters") : t("Top sub gifters")}
        aside={<span className="text-xs font-normal text-fog">{t(WHEN[block.period])}</span>}
      />
      {people.length === 0 && <Blank loading={isLoading}>{t("Nobody here yet")}</Blank>}
      {people.length > 0 && block.look === "podium" ? (
        <ol className="flex flex-[var(--tall,1)] items-end [justify-content:var(--ax,flex-start)] gap-2">
          {people.map((person, i) => (
            <li
              key={person.userId}
              className={cn(
                "flex min-w-0 flex-[var(--col,1)] flex-col items-center gap-1.5 text-center",
                i === 0 ? "order-2" : i === 1 ? "order-1" : "order-3",
              )}
            >
              {i === 0 && <Crown aria-hidden className="size-4 text-signal" />}
              <Face name={person.username} className={i === 0 ? "size-9 text-sm" : "size-8 text-xs"} />
              <span className="max-w-full truncate text-xs font-semibold">{person.username}</span>
              <span
                className={cn(
                  "flex w-full flex-col items-center justify-center rounded-t-xl rounded-b-md px-1 leading-tight",
                  i === 0 ? "h-14 bg-signal text-signal-ink" : i === 1 ? "h-11 bg-raised" : "h-8 flex-row gap-1.5 bg-raised",
                )}
              >
                <b className="text-base">{i + 1}</b>
                <span className={cn("max-w-full truncate text-2xs", i > 0 && "text-fog")}>{amount(person)}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <ol className="flex flex-[var(--tall,1)] flex-col gap-1.5">
          {people.map((person, i) => (
            <li
              key={person.userId}
              className="relative flex max-h-12 flex-[1_0_34px] items-center [justify-content:var(--ax,flex-start)] gap-2.5 overflow-hidden rounded-xl bg-raised px-2.5"
            >
              <span
                aria-hidden
                className={cn("absolute inset-y-0 left-0 rounded-xl", i === 0 ? "bg-signal/30" : "bg-hover")}
                style={{ width: `${(person.quantity / most) * 100}%` }}
              />
              <span className="relative grid w-4 shrink-0 place-items-center text-xs font-bold text-fog">
                {i === 0 ? <Crown aria-label="1" className="size-4 text-signal" /> : i + 1}
              </span>
              <Face name={person.username} className="relative size-6 text-2xs" />
              <span className="relative min-w-0 flex-[var(--fill,1)] truncate font-semibold">{person.username}</span>
              <span className="relative shrink-0 text-xs text-mist tabular">{amount(person)}</span>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}
