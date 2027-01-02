import { useQuery } from "@tanstack/react-query";
import { goalsQuery } from "@/features/chat/channelQueries";
import type { GoalType } from "@/kick/unofficial/goals";
import { getLanguage, t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Blank } from "./live";
import { Sheet, Title, type BlockContext } from "./parts";

const NAMES: Record<GoalType, string> = { followers: "Followers", subscriptions: "Subscribers", kicks: "KICKs" };
/** Around a circle with a radius of 23. */
const ROUND = 2 * Math.PI * 23;

export function GoalsBlock({ block, ctx }: { block: BlockOf<"goals">; ctx: BlockContext }) {
  const { data, isLoading } = useQuery(goalsQuery(ctx.slug));
  const goals = data ?? [];
  const count = (n: number) => n.toLocaleString(getLanguage());
  return (
    <Sheet>
      <Title block={block} />
      {goals.length === 0 && <Blank loading={isLoading}>{t("No goal is running right now")}</Blank>}
      <div
        className={
          block.look === "rings"
            ? "flex flex-wrap items-center [justify-content:var(--ax,space-evenly)] gap-x-5 gap-y-3"
            : "flex flex-col gap-3"
        }
      >
        {goals.map((goal) => {
          const share = Math.max(0, Math.min(1, goal.current / goal.target));
          const bar = {
            role: "progressbar",
            "aria-label": t(NAMES[goal.type]),
            "aria-valuemin": 0,
            "aria-valuemax": goal.target,
            "aria-valuenow": goal.current,
          };
          return block.look === "rings" ? (
            <div key={goal.id} className="flex items-center gap-3">
              <span {...bar} className="relative grid size-[66px] shrink-0 place-items-center text-[0.8125rem] font-bold tabular">
                <svg viewBox="0 0 54 54" aria-hidden className="absolute inset-0 -rotate-90 fill-none [stroke-width:6]">
                  <circle cx="27" cy="27" r="23" className="stroke-hover" />
                  <circle
                    cx="27"
                    cy="27"
                    r="23"
                    strokeLinecap="round"
                    strokeDasharray={`${share * ROUND} ${ROUND}`}
                    className="stroke-signal transition-[stroke-dasharray] duration-500"
                  />
                </svg>
                {Math.floor(share * 100)} %
              </span>
              <span className="leading-tight">
                <span className="block text-xs text-fog">{t(NAMES[goal.type])}</span>
                <span className="block text-lg font-bold tracking-[-0.02em] tabular">{count(goal.current)}</span>
                <span className="block text-xs text-fog tabular">{t("of {count}", { count: count(goal.target) })}</span>
              </span>
            </div>
          ) : (
            <div key={goal.id}>
              <p className="mb-1.5 truncate text-xs text-fog tabular">
                <span className="mr-1.5 text-lg leading-none font-bold tracking-[-0.02em] text-paper">{count(goal.current)}</span>/{" "}
                {count(goal.target)} · {t(NAMES[goal.type])}
              </p>
              <div {...bar} className="h-2 overflow-hidden rounded-full bg-hover">
                <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
