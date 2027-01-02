import { useQuery } from "@tanstack/react-query";
import { Avatar } from "@/components/Avatar";
import { useSettings } from "@/features/settings/settings";
import { getChannelsBySlug } from "@/kick/official/channels";
import { getLiveStreamsForUsers } from "@/kick/official/livestreams";
import { getUsers } from "@/kick/official/users";
import type { LiveStream } from "@/kick/types";
import { channelHref } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { useDebounced } from "@/hooks/useDebounced";
import { t } from "@/i18n";
import { isChannelName } from "../links";
import type { BlockOf } from "../schema";
import { Blank, Go, Shot } from "./live";
import { Nothing, Sheet, Title, type BlockContext } from "./parts";

interface Friend {
  slug: string;
  name: string;
  avatarUrl: string | null;
  live: LiveStream | null;
}

/** All of them at once, in the partner's order; a name Kick does not know is left out. */
async function getFriends(slugs: readonly string[]): Promise<Friend[]> {
  // Some addresses have a hyphen where the name has an underscore, others keep it.
  const spellings = (slug: string) => [slug, slug.replace(/_/g, "-")];
  const channels = await getChannelsBySlug([...new Set(slugs.flatMap(spellings))]);
  const ids = channels.map((c) => c.userId);
  const [users, streams] = ids.length ? await Promise.all([getUsers(ids), getLiveStreamsForUsers(ids)]) : [[], []];
  const found = slugs.flatMap((slug) => channels.find((c) => spellings(slug).includes(c.slug)) ?? []);
  return [...new Set(found)].map(({ slug, userId }) => {
    const user = users.find((u) => u.id === userId);
    return { slug, name: user?.name ?? slug, avatarUrl: user?.avatarUrl ?? null, live: streams.find((s) => s.userId === userId) ?? null };
  });
}

export function FriendsBlock({ block, ctx }: { block: BlockOf<"friends">; ctx: BlockContext }) {
  const names = block.rows.map((row) => row.slug.toLowerCase()).filter(isChannelName);
  // As one text, so that it changes only with the names; the dashboard draws the block at every letter typed.
  const settled = useDebounced(names.join(" "), 600);
  const slugs = settled ? settled.split(" ") : [];
  const hidden = useSettings((s) => s.hiddenChannels);
  const { data, isLoading } = useQuery({
    queryKey: ["partner-friends", slugs],
    queryFn: () => getFriends(slugs),
    enabled: slugs.length > 0,
    staleTime: 60_000,
    refetchInterval: 60_000,
    placeholderData: (before) => (slugs.length > 0 ? before : undefined),
  });
  const all = (data ?? []).filter((f) => !hidden.includes(f.slug));
  const friends = block.liveFirst ? [...all.filter((f) => f.live), ...all.filter((f) => !f.live)] : all;
  const row = block.look === "row";
  return (
    <Sheet top={!row}>
      <Title block={block} fallback={t("Befriended streamers")} />
      {slugs.length === 0 ? <Nothing /> : friends.length === 0 && <Blank loading={isLoading}>{t("Nobody here yet")}</Blank>}
      <div className={row ? "flex flex-wrap [justify-content:var(--ax,flex-start)] gap-x-3 gap-y-2" : "flex flex-col gap-1"}>
        {friends.map(({ slug, name, avatarUrl, live }) => {
          const go = { ctx, href: channelHref(slug), title: live?.title };
          if (row)
            return (
              <Go key={slug} {...go} className="flex w-[68px] flex-col items-center gap-1.5 rounded-xl py-1 text-center">
                <span className="relative">
                  <Avatar src={avatarUrl} name={name} size={44} className={live ? "ring-2 ring-signal" : "opacity-60"} />
                  {live && (
                    <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full whitespace-nowrap bg-signal px-1.5 text-[0.5625rem] leading-4 font-bold text-signal-ink uppercase">
                      {t("Live")}
                    </span>
                  )}
                </span>
                <span className={cn("max-w-full truncate text-xs", live ? "font-semibold" : "text-fog")}>{name}</span>
              </Go>
            );
          return live ? (
            <Go
              key={slug}
              {...go}
              className="flex items-center [justify-content:var(--ax,flex-start)] gap-3 rounded-[14px] bg-raised p-1.5 [text-align:var(--tx,left)] transition-colors hover:bg-hover"
            >
              <span className="relative">
                <Shot srcs={[live.thumbnailUrl]} className="h-12 w-[86px]" />
                <span className="absolute bottom-1 left-1 flex items-center gap-1 rounded-full bg-black/75 px-1.5 text-2xs font-semibold text-white tabular">
                  <i className="size-1.5 rounded-full bg-signal" />
                  {formatViewers(live.viewers)}
                </span>
              </span>
              <span className="min-w-0 flex-[var(--fill,1)]">
                <span className="block truncate font-semibold">{name}</span>
                <span className="block truncate text-xs text-fog">{live.category?.name ?? live.title}</span>
              </span>
            </Go>
          ) : (
            <Go
              key={slug}
              {...go}
              className="flex items-center [justify-content:var(--ax,flex-start)] gap-2.5 rounded-xl px-1.5 py-1 [text-align:var(--tx,left)] transition-colors hover:bg-raised"
            >
              <Avatar src={avatarUrl} name={name} size={24} className="opacity-70" />
              <span className="min-w-0 flex-[var(--fill,1)] truncate text-mist">{name}</span>
              <span className="text-xs text-fog">{t("offline")}</span>
            </Go>
          );
        })}
      </div>
    </Sheet>
  );
}
