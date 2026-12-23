import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AtSign, Search } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { Popover } from "@/components/Popover";
import { useNow } from "@/components/useNow";
import { CHATTER_GROUPS, getActiveChatters, type ActiveChatters, type ChatterGroup } from "@/kick/unofficial/activeChatters";
import { CHANNEL_REFRESH_MS, channelQuery } from "@/features/channel/useChannel";
import { useSession } from "@/features/auth/session";
import { useSettled } from "@/hooks/useSettled";
import { t } from "@/i18n";
import type { ChannelStats } from "./channelStats";
import { insertIntoComposer } from "./composerBus";
import { requestUserCard } from "./userCardBus";

const POLL_MS = 60_000;
/** A big chat has thousands of names; the list shows this many per group (the search reaches the rest). */
const SHOWN_PER_GROUP = 100;

function groupTitle(group: ChatterGroup): string {
  switch (group) {
    case "moderators":
      return t("Moderators");
    case "vips":
      return t("VIPs");
    case "ogs":
      return t("OGs");
    case "bots":
      return t("Bots");
    default:
      return t("Chatters");
  }
}

/**
 * "● Chatters 12": people writing in chat now, as kick.com counts them (refreshed every minute). Click for who they are;
 * a name opens that chatter's card, the @ puts a mention into the message box. While kick.com has not answered, or if it
 * fails, our own count of who wrote in the last 5 minutes stands in (no list then). The share of viewers is in the tooltip.
 */
export function ChattersBadge({ slug, channelId, stats }: { slug: string; channelId: number | undefined; stats: ChannelStats | null }) {
  const canQuery = useSession((s) => s.phase !== "booting" && s.phase !== "setup");
  const kick = useQuery({
    queryKey: ["active-chatters", channelId],
    queryFn: () => getActiveChatters(channelId as number),
    enabled: useSettled(channelId) && channelId !== undefined,
    refetchInterval: POLL_MS,
    staleTime: POLL_MS / 2,
  }).data;
  // Shares the official API channel query with ChannelPage / SideChat, avoiding extra kick.com hits.
  const viewers = useQuery({
    ...channelQuery(slug),
    enabled: canQuery,
    refetchInterval: CHANNEL_REFRESH_MS,
  }).data?.live?.viewers;
  const shareFor = (count: number) => (viewers ? ` · ${Math.min(100, Math.round((count / viewers) * 100))} % ${t("of viewers")}` : "");
  const className = "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-2xs text-mist";
  if (!kick) {
    if (!stats) return null;
    return <FallbackChattersBadge stats={stats} shareFor={shareFor} className={className} />;
  }
  const count = kick.total;
  const share = shareFor(count);
  const badge = (
    <>
      <span className="size-1.5 rounded-full bg-signal" />
      <span className="@max-[20rem]/chathead:hidden">{t("Chatters")}</span>
      <span className="font-mono tabular text-paper">{count}</span>
    </>
  );
  const title = `${t("Chatting now")}${share}`;
  return (
    <Popover
      label={t("Chatters")}
      className="w-72"
      fixed
      trigger={(open) => (
        // The tooltip sits on the badge only: on the wrapper it would also pop up over the names.
        <span
          title={title}
          className={`${className} transition-colors hover:bg-hover hover:text-paper ${open ? "bg-hover text-paper" : ""}`}
        >
          {badge}
        </span>
      )}
    >
      {() => <ChatterList kick={kick} />}
    </Popover>
  );
}

function ChatterList({ kick }: { kick: ActiveChatters }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const searching = needle !== "";
  const groups = CHATTER_GROUPS.map((group) => {
    const all = kick.groups[group];
    const found = searching ? all.filter((p) => p.username.toLowerCase().includes(needle)) : all;
    return { group, found, shown: searching ? found : found.slice(0, SHOWN_PER_GROUP) };
  }).filter((g) => g.found.length > 0);

  return (
    <div className="flex max-h-96 flex-col">
      <div className="flex items-center gap-2 border-b border-seam px-3 py-2.5">
        <Search className="size-3.5 shrink-0 text-fog" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Find a chatter")}
          aria-label={t("Find a chatter")}
          className="min-w-0 flex-1 bg-transparent text-[0.8125rem] text-paper outline-none placeholder:text-fog"
        />
        <span className="rounded-full bg-raised px-2 py-0.5 font-mono text-2xs text-mist tabular">{kick.total}</span>
      </div>
      <div className="overflow-y-auto overscroll-contain pb-1.5">
        {groups.length === 0 && (
          <p className="px-4 py-6 text-center text-xs text-fog">
            {searching ? t("No one by that name") : t("Nobody is chatting right now")}
          </p>
        )}
        {groups.map(({ group, found, shown }) => (
          <section key={group}>
            <h3 className="sticky top-0 z-10 flex items-center justify-between bg-graphite/95 px-3 pt-2.5 pb-1 text-2xs font-semibold tracking-wider text-fog uppercase backdrop-blur">
              {groupTitle(group)}
              <span className="font-mono tabular">{found.length}</span>
            </h3>
            <ul className="px-1.5">
              {shown.map((person) => (
                <li key={person.username} className="group/person flex items-center rounded-lg transition-colors hover:bg-hover">
                  <button
                    type="button"
                    onClick={() => requestUserCard(person.username)}
                    title={t("Open card")}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[0.8125rem] text-paper"
                  >
                    <Avatar src={person.avatar} name={person.username} size={24} />
                    <span className="min-w-0 truncate">{person.username}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertIntoComposer(`@${person.username} `)}
                    aria-label={t("Mention {v1}", { v1: person.username })}
                    title={t("Mention")}
                    className="mr-1 flex size-7 shrink-0 items-center justify-center rounded-md text-fog transition-colors hover:bg-signal-soft hover:text-signal focus-visible:bg-signal-soft focus-visible:text-signal"
                  >
                    <AtSign className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            {found.length > shown.length && (
              <p className="px-4 py-1 text-2xs text-fog">{t("and {v1} more", { v1: found.length - shown.length })}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function FallbackChattersBadge({
  stats,
  shareFor,
  className,
}: {
  stats: ChannelStats;
  shareFor: (count: number) => string;
  className: string;
}) {
  const now = useNow();
  const count = stats.chattersNow(now);
  return (
    <span title={`${t("Chatting now")}${shareFor(count)}`} className={className}>
      <span className="size-1.5 rounded-full bg-signal" />
      {t("Chatters")} <span className="font-mono tabular text-paper">{count}</span>
    </span>
  );
}
