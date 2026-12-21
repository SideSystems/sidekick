import { useState } from "react";
import { keyOf } from "@/lib/channelKey";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Crown, Gift } from "lucide-react";
import { ArrowDown } from "@/components/animate-ui/icons/arrow-down";
import { ArrowUp } from "@/components/animate-ui/icons/arrow-up";
import { Link, useLocation } from "wouter";
import { useUi } from "@/app/ui";
import { Pills } from "@/features/bigpicture/BigPictureParts";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo } from "@/lib/format";
import { subscriberBadgeFor } from "@/kick/subscriberBadges";
import { getMySubscriptions, getSubscriptionDetails, type Subscription, type SubscriptionDetails } from "@/kick/unofficial/subscriptions";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { signIn } from "@/features/auth/session";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { useLibrary } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { ErrorLine } from "./DropsPage";
import { PageHeader } from "./pageParts";
import { t } from "@/i18n";

type SortKey = "channel" | "status" | "months" | "expires" | "following" | "gifted";

interface Row {
  sub: Subscription;
  details: SubscriptionDetails | undefined;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

function time(value: string | null | undefined): number | null {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

const SORTERS: Record<SortKey, (a: Row, b: Row) => number> = {
  channel: (a, b) => a.sub.username.localeCompare(b.sub.username),
  status: (a, b) => Number(b.sub.status === "active") - Number(a.sub.status === "active"),
  months: (a, b) => (a.details?.months ?? -1) - (b.details?.months ?? -1),
  expires: (a, b) => (time(a.sub.expiresAt) ?? Infinity) - (time(b.sub.expiresAt) ?? Infinity),
  following: (a, b) => (time(a.details?.followingSince) ?? Infinity) - (time(b.details?.followingSince) ?? Infinity),
  gifted: (a, b) => (a.details?.giftedSubs ?? 0) - (b.details?.giftedSubs ?? 0),
};

/** Your subscriptions as a table: status, how long you've been subbed, renewal, follow age and gifts. */
export function SubscriptionsPage() {
  const session = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const subs = useQuery({
    queryKey: ["my-subscriptions"],
    queryFn: getMySubscriptions,
    enabled: session === "connected",
    staleTime: 5 * 60_000,
  });
  const details = useQueries({
    queries: (subs.data ?? []).map((sub) => ({
      queryKey: ["sub-details", sub.slug],
      queryFn: () => getSubscriptionDetails(sub.slug),
      staleTime: 5 * 60_000,
    })),
  });
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "status", desc: false });
  const bigPicture = useUi((s) => s.bigPicture);

  const rows: Row[] = (subs.data ?? []).map((sub, i) => ({ sub, details: details[i]?.data }));
  const sorter = SORTERS[sort.key];
  // Ties keep Kick's order (active first, soonest expiry).
  rows.sort((a, b) => (sort.desc ? -sorter(a, b) : sorter(a, b)));

  const active = rows.filter((r) => r.sub.status === "active").length;
  const gifted = rows.reduce((sum, r) => sum + (r.details?.giftedSubs ?? 0), 0);
  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === "months" || key === "gifted" }));

  return (
    <Panel>
      <div
        data-bp-page
        className="mx-auto flex max-w-[1200px] flex-col gap-6 px-8 py-8 [[data-bp]_&]:max-w-[1600px] [[data-bp]_&]:px-10 [[data-bp]_&]:pb-24"
      >
        <PageHeader
          icon={<Crown />}
          title={t("Subscriptions")}
          subtitle={
            subs.data
              ? `${active} active · ${rows.length} total${gifted > 0 ? t(" · {v1} subs gifted", { v1: gifted.toLocaleString() }) : ""}`
              : t("Channels you're subscribed to on Kick.")
          }
        />
        {session !== "connected" ? (
          <Notice
            title={kickSessionPossible ? t("Sign in to kick.com to see your subscriptions") : noKickSessionOnLinuxHint()}
            action={
              kickSessionPossible && (
                <Button variant="primary" size="sm" onClick={() => void signIn()}>
                  {t("Sign in")}
                </Button>
              )
            }
          >
            {t("Subscriptions are kept on your Kick account.")}
          </Notice>
        ) : subs.error ? (
          <ErrorLine error={subs.error} onRetry={() => void subs.refetch()} />
        ) : !subs.data ? (
          <Skeleton className="h-64 w-full rounded-2xl" />
        ) : rows.length === 0 ? (
          <p className="text-[0.8125rem] text-fog">{t("You're not subscribed to any channel.")}</p>
        ) : bigPicture ? (
          <div className="flex flex-col gap-6">
            <Pills label={t("Sort by")} value={sort.key} options={SORT_OPTIONS} onChange={toggleSort} />
            <div className="-m-3 grid grid-cols-2 gap-6 p-3">
              {rows.map((row) => (
                <SubCard key={`${row.sub.slug}:${row.sub.gifted}`} row={row} />
              ))}
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl bg-raised/40 ring-1 ring-white/[0.05]">
            <table className="w-full border-collapse text-left text-[0.8125rem]">
              <thead>
                <tr className="border-b border-seam text-2xs font-semibold tracking-[0.06em] text-fog uppercase">
                  <Th label={t("Channel")} k="channel" sort={sort} onSort={toggleSort} />
                  <Th label={t("Status")} k="status" sort={sort} onSort={toggleSort} />
                  <Th label={t("Subscribed")} k="months" sort={sort} onSort={toggleSort} />
                  <Th label={t("Renews / ends")} k="expires" sort={sort} onSort={toggleSort} />
                  <Th label={t("Following since")} k="following" sort={sort} onSort={toggleSort} />
                  <Th label={t("Gifted")} k="gifted" sort={sort} onSort={toggleSort} align="right" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <SubRow key={`${row.sub.slug}:${row.sub.gifted}`} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Panel>
  );
}

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "status", label: "Status" },
  { value: "channel", label: "Channel" },
  { value: "months", label: "Months" },
  { value: "expires", label: "Renewal" },
  { value: "gifted", label: "Gifted" },
];

/** A subscription in Big Picture: one big card for the keyboard to land on, instead of a row of a table. */
function SubCard({ row }: { row: Row }) {
  const { sub, details } = row;
  const now = useNow();
  const { snapshot } = useLiveFollows();
  const follow = useLibrary((s) => s.follows.find((f) => f.slug.toLowerCase() === sub.slug.toLowerCase()));
  const live = follow ? snapshot.streams.has(keyOf(follow)) : false;
  const badges = useWebChannel(sub.slug).data?.subscriberBadges ?? [];
  const badge = details && details.months > 0 ? subscriberBadgeFor(details.months, badges) : null;
  const active = sub.status === "active";
  const expires = time(sub.expiresAt);
  return (
    <Link href={`/c/${sub.slug}`} className="bp-card block rounded-3xl outline-offset-4">
      <div className="bp-thumb flex items-center gap-6 rounded-3xl bg-graphite p-6 ring-1 ring-white/[0.06]">
        <Avatar src={sub.avatarUrl} name={sub.username} size={80} live={live} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="bp-title flex items-center gap-2.5 truncate font-display text-3xl font-bold tracking-[-0.02em] text-paper">
            {sub.username}
            {sub.gifted && <Gift className="size-6 shrink-0 text-amber" aria-label={t("Gifted to you")} />}
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-lg">
            <span
              className={cn(
                "rounded-full px-3 py-0.5 text-base font-semibold",
                active ? "bg-signal-soft text-signal" : "bg-ink/70 text-mist ring-1 ring-white/[0.05]",
              )}
            >
              {active ? t("Active") : sub.status === "canceled" ? t("Canceled") : sub.status || "—"}
            </span>
            {details && (
              <span className="flex items-center gap-2 text-mist">
                {badge && <img src={badge} alt="" className="size-6 object-contain" />}
                <span className="font-semibold text-paper tabular">{details.months}</span> {details.months === 1 ? t("month") : t("months")}
              </span>
            )}
            {live && <span className="font-semibold text-signal">{t("Live now")}</span>}
          </span>
          {expires !== null && (
            <span className="text-base text-fog">
              {active ? t("Renews ") : expires > now ? t("Ends ") : t("Ended ")}
              {dateFormat.format(expires)} · {formatAgo(expires, now)}
            </span>
          )}
        </div>
        {details && details.giftedSubs > 0 && (
          <span className="flex shrink-0 flex-col items-center text-amber">
            <Gift className="size-7" />
            <span className="mt-1 text-2xl font-bold tabular">{details.giftedSubs.toLocaleString()}</span>
            <span className="text-sm text-fog">{t("gifted")}</span>
          </span>
        )}
      </div>
    </Link>
  );
}

function Th({
  label,
  k,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; desc: boolean };
  onSort(key: SortKey): void;
  align?: "left" | "right";
}) {
  const activeKey = sort.key === k;
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <th
      className={cn("px-4 py-3 font-semibold", align === "right" && "text-right")}
      aria-sort={activeKey ? (sort.desc ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn("inline-flex items-center gap-1 uppercase transition-colors hover:text-paper", activeKey && "text-paper")}
      >
        {t(label)}
        <Arrow className={cn("size-3", activeKey ? "opacity-100" : "opacity-0")} />
      </button>
    </th>
  );
}

function SubRow({ row }: { row: Row }) {
  const { sub, details } = row;
  const [, navigate] = useLocation();
  const now = useNow();
  const { snapshot } = useLiveFollows();
  const follow = useLibrary((s) => s.follows.find((f) => f.slug.toLowerCase() === sub.slug.toLowerCase()));
  const live = follow ? snapshot.streams.has(keyOf(follow)) : false;
  const badges = useWebChannel(sub.slug).data?.subscriberBadges ?? [];
  const badge = details && details.months > 0 ? subscriberBadgeFor(details.months, badges) : null;
  const active = sub.status === "active";
  const expires = time(sub.expiresAt);
  const followingSince = time(details?.followingSince);

  return (
    <tr
      onClick={() => navigate(`/c/${sub.slug}`)}
      className="cursor-pointer border-b border-seam/70 transition-colors last:border-b-0 hover:bg-hover/60"
    >
      <td className="px-4 py-3">
        <span className="flex items-center gap-3">
          <Avatar src={sub.avatarUrl} name={sub.username} size={32} live={live} />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5 truncate font-semibold text-paper">
              {sub.username}
              {sub.gifted && <Gift className="size-3.5 shrink-0 text-amber" aria-label={t("Gifted to you")} />}
            </span>
            {live && <span className="text-2xs font-semibold text-signal">{t("Live now")}</span>}
          </span>
        </span>
      </td>
      <td className="px-4 py-3">
        <span
          className={cn(
            "rounded-md px-2 py-0.5 text-2xs font-semibold",
            active ? "bg-signal-soft text-signal" : "bg-ink/70 text-mist ring-1 ring-white/[0.05]",
          )}
        >
          {active ? t("Active") : sub.status === "canceled" ? t("Canceled") : sub.status || "—"}
        </span>
      </td>
      <td className="px-4 py-3">
        {details ? (
          <span className="flex items-center gap-2">
            {badge && <img src={badge} alt="" className="size-5 object-contain" />}
            <span className="font-semibold text-paper tabular">{details.months}</span>
            <span className="text-fog">{details.months === 1 ? t("month") : t("months")}</span>
          </span>
        ) : (
          <Skeleton className="h-4 w-20" />
        )}
      </td>
      <td className="px-4 py-3">
        {expires !== null ? (
          <span className="flex flex-col">
            <span className="text-paper">{dateFormat.format(expires)}</span>
            <span className="text-2xs text-fog">
              {active ? t("renews ") : expires > now ? t("ends ") : t("ended ")}
              {formatAgo(expires, now)}
            </span>
          </span>
        ) : (
          <span className="text-fog">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        {details ? (
          followingSince !== null ? (
            <span className="flex flex-col">
              <span className="text-paper">{dateFormat.format(followingSince)}</span>
              <span className="text-2xs text-fog">{formatAgo(followingSince, now)}</span>
            </span>
          ) : (
            <span className="text-fog">{t("Not following")}</span>
          )
        ) : (
          <Skeleton className="h-4 w-24" />
        )}
      </td>
      <td className="px-4 py-3 text-right">
        {details ? (
          details.giftedSubs > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-amber tabular">
              <Gift className="size-3.5" />
              {details.giftedSubs.toLocaleString()}
            </span>
          ) : (
            <span className="text-fog">—</span>
          )
        ) : (
          <Skeleton className="ml-auto h-4 w-10" />
        )}
      </td>
    </tr>
  );
}
