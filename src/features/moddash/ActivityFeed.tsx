import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, Heart, MessageCircle, Sparkles, Sticker, Swords } from "lucide-react";
import { useNow } from "@/components/useNow";
import { describeError } from "@/kick/errors";
import { getChannelActivity, type ActivityEvent } from "@/kick/unofficial/modTools";
import { formatAgo } from "@/lib/format";
import { FilterMenu } from "./ModActions";
import { setHiddenActivity, useModDashLayout } from "./modDashLayout";
import { t, tn } from "@/i18n";

/** The kinds of activity a moderator can filter on, as the dashboard on kick.com groups them. */
const CATEGORIES = [
  { id: "followers", label: "Followers", types: ["FollowerAdded"] },
  {
    id: "gifted",
    get label() {
      return t("Gifted subs");
    },
    types: ["SubscriptionGifted"],
  },
  { id: "raids", label: "Raids", types: ["HostReceived"] },
  { id: "subs", label: "Subscribers", types: ["CelebrationConsumed", "SubscriptionCreated", "SubscriptionRenewed"] },
  { id: "rewards", label: "Rewards", types: ["RedeemedReward"] },
  { id: "kicks", label: "KICKs gifts", types: ["KicksGifted"] },
  { id: "first", label: "First-time chatters", types: ["FirstTimeChatter"] },
] as const;

function categoryOf(type: string): string | null {
  return CATEGORIES.find((c) => (c.types as readonly string[]).includes(type))?.id ?? null;
}

const ICONS: Record<string, ReactNode> = {
  followers: <Heart className="size-4" />,
  gifted: <Gift className="size-4" />,
  raids: <Swords className="size-4" />,
  subs: <Sparkles className="size-4" />,
  rewards: <Sticker className="size-4" />,
  kicks: <Gift className="size-4" />,
  first: <MessageCircle className="size-4" />,
};

const plural = (n: number, word: string) => tn(n, `{count} ${word}`, `{count} ${word}s`);

/** What a line says: the one who did it as the title, and the sentence under it. */
function describe(e: ActivityEvent): { title: string; line: string } {
  const title = e.user ?? t("Someone");
  switch (e.type) {
    case "FollowerAdded":
      return { title, line: t("followed the channel") };
    case "SubscriptionCreated":
      return { title, line: t("subscribed") };
    case "SubscriptionRenewed":
      return { title, line: e.count ? t("resubscribed for {amount}", { amount: plural(e.count, "month") }) : t("resubscribed") };
    case "SubscriptionGifted": {
      const who = e.recipients.length > 0 ? `: ${e.recipients.slice(0, 5).join(", ")}${e.recipients.length > 5 ? "…" : ""}` : "";
      return { title, line: `${t("gifted {amount}", { amount: plural(e.recipients.length || e.count || 1, "sub") })}${who}` };
    }
    case "HostReceived":
      return { title, line: e.count ? t("raided with {amount}", { amount: plural(e.count, "viewer") }) : t("raided the channel") };
    case "CelebrationConsumed":
      return { title, line: t("used a celebration") };
    case "RedeemedReward":
      return { title, line: t("redeemed {what}", { what: e.detail ?? t("a reward") }) };
    case "KicksGifted":
      return {
        title,
        line: `${t("sent {what}", { what: e.detail ?? t("a gift") })}${e.count ? t(" ({count} KICKs)", { count: e.count }) : ""}`,
      };
    case "FirstTimeChatter":
      return { title, line: t("sent a first message") };
    default:
      return { title, line: e.type };
  }
}

/** The header control of the Activity feed widget. */
export function ActivityFilter() {
  const hidden = useModDashLayout((s) => s.hiddenActivity);
  return <FilterMenu label={t("Filter activity")} categories={CATEGORIES} hidden={hidden} onChange={setHiddenActivity} />;
}

/** What happened on the channel lately (follows, subs, gifts, raids, rewards), newest first. It refreshes by itself. */
export function ActivityBody({ slug }: { slug: string }) {
  const hidden = useModDashLayout((s) => s.hiddenActivity);
  const now = useNow();
  const events = useQuery({
    queryKey: ["channel-activity", slug],
    queryFn: () => getChannelActivity(slug),
    refetchInterval: 10_000,
    staleTime: 5_000,
  });
  if (events.isPending) return <p className="p-4 text-center text-xs text-fog">{t("Loading…")}</p>;
  if (events.error)
    return (
      <p role="alert" className="p-4 text-xs text-alert">
        {describeError(events.error)}
      </p>
    );
  const shown = (events.data ?? []).filter((e) => {
    const category = categoryOf(e.type);
    return category === null || !hidden.includes(category);
  });
  if (shown.length === 0) return <p className="p-4 text-center text-xs text-fog">{t("No activity to show.")}</p>;
  return (
    <ul>
      {shown.map((e, i) => {
        const { title, line } = describe(e);
        return (
          <li key={`${e.at}-${e.type}-${i}`} className="flex gap-3 border-b border-seam px-3.5 py-2.5">
            <span className="mt-0.5 text-mist">{ICONS[categoryOf(e.type) ?? ""] ?? <Heart className="size-4" />}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-paper">{t(title)}</span>
                <time dateTime={new Date(e.at).toISOString()} className="shrink-0 text-2xs text-fog">
                  {formatAgo(e.at, now)}
                </time>
              </span>
              <span className="text-2xs break-words text-fog">{line}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
