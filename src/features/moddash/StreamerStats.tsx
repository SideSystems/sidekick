import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { describeError } from "@/kick/errors";
import { dayOf, getSubCounts, getSubStats } from "@/kick/unofficial/streamerStats";
import { useModeration } from "@/features/chat/useModeration";
import { cn } from "@/lib/cn";
import { t, tn } from "@/i18n";

const PERIODS = [7, 30] as const;

function Tile({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-raised/50 px-3 py-2.5 ring-1 ring-white/[0.05]">
      <span className="font-display text-lg leading-tight font-semibold text-paper tabular">{value.toLocaleString()}</span>
      <span className="truncate text-2xs text-fog">{label}</span>
      {note && <span className="truncate text-2xs text-mist">{note}</span>}
    </div>
  );
}

/** The broadcaster's subs: new, renewed and gifted over the last 7 or 30 days, per day, and how many are active. Only the broadcaster sees it. */
export function StreamerStatsBody({ slug }: { slug: string }) {
  const { iAmBroadcaster } = useModeration(slug);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(7);
  const now = new Date();
  const start = dayOf(now, period - 1);
  const end = dayOf(now);
  const stats = useQuery({
    queryKey: ["sub-stats", slug, start, end],
    queryFn: () => getSubStats(slug, start, end),
    enabled: iAmBroadcaster,
    staleTime: 5 * 60_000,
  });
  const counts = useQuery({
    queryKey: ["sub-counts", slug],
    queryFn: () => getSubCounts(slug),
    enabled: iAmBroadcaster,
    staleTime: 5 * 60_000,
  }).data;
  if (!iAmBroadcaster) return <p className="p-4 text-xs text-fog">{t("Only the broadcaster sees the channel's stats.")}</p>;
  if (stats.error)
    return (
      <p role="alert" className="p-4 text-xs text-alert">
        {describeError(stats.error)}
      </p>
    );
  const data = stats.data;
  const max = Math.max(1, ...(data?.days.map((d) => d.subs + d.renewals + d.gifts) ?? []));
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex gap-1" role="radiogroup" aria-label={t("Period")}>
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={period === p}
            onClick={() => setPeriod(p)}
            className={cn(
              "rounded-md px-2 py-1 text-2xs font-semibold transition-colors",
              period === p ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
            )}
          >
            {tn(p, "{count} day", "{count} days")}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
        <Tile label={t("New subs")} value={data?.subs ?? 0} />
        <Tile label={t("Renewals")} value={data?.renewals ?? 0} />
        <Tile label={t("Gifted subs")} value={data?.gifts ?? 0} />
        {counts && (
          <Tile
            label={t("Active subs")}
            value={counts.active}
            note={counts.cancelled > 0 ? t("{count} cancelled", { count: counts.cancelled }) : undefined}
          />
        )}
      </div>
      {data && data.days.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex h-20 items-end gap-0.5" aria-hidden>
            {data.days.map((d) => {
              const total = d.subs + d.renewals + d.gifts;
              return (
                <div
                  key={d.day}
                  title={`${d.day}: ${t("{subs} new, {renewals} renewed, {gifts} gifted", { subs: d.subs, renewals: d.renewals, gifts: d.gifts })}`}
                  className="min-w-0 flex-1 rounded-t-sm bg-signal/70 transition-[height] duration-300 hover:bg-signal"
                  style={{ height: `${Math.max(total > 0 ? 6 : 2, (total / max) * 100)}%`, opacity: total > 0 ? 1 : 0.25 }}
                />
              );
            })}
          </div>
          <div className="flex justify-between text-2xs text-fog tabular">
            <span>{data.days[0]?.day}</span>
            <span>{data.days.at(-1)?.day}</span>
          </div>
        </div>
      )}
      {counts?.last && <p className="text-2xs text-fog">{t("Latest subscriber: {name}", { name: counts.last })}</p>}
    </div>
  );
}
