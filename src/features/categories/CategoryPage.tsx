import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Check } from "@/components/animate-ui/icons/check";
import { Heart } from "@/components/animate-ui/icons/heart";
import { Link } from "wouter";
import { Notice } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { getCategory, toggleCategoryFollow, type CategoryDetail } from "@/kick/unofficial/categories";
import { Button } from "@/components/Button";
import { useKickSession } from "@/features/auth/kickSession";
import { useUi } from "@/app/ui";
import { BigPictureCategory } from "@/features/bigpicture/BigPictureCategory";
import { LanguageChips, LiveStreamList } from "./browseParts";
import { Segmented } from "@/components/PageKit";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import type { Platform } from "@/lib/channelKey";
import { getTwitchGame, isTwitchCategory, TWITCH_CATEGORY_PREFIX } from "@/platforms/twitch/directory";
import { t } from "@/i18n";
import { updateSettings, useSettings } from "@/features/settings/settings";

export function CategoryPage({ slug }: { slug: string }) {
  const bigPicture = useUi((s) => s.bigPicture);
  return bigPicture ? <BigPictureCategory slug={slug} /> : <RegularCategoryPage slug={slug} />;
}

/**
 * One category, like kick.com/category/{slug}: cover, stats, then its live streams by viewers. A Twitch category's slug is
 * `twitch:<slug>`; a Kick category also offers the Twitch streams of the category Twitch calls by the same name.
 */
function RegularCategoryPage({ slug }: { slug: string }) {
  const onTwitch = isTwitchCategory(slug);
  const twitchSlug = onTwitch ? slug.slice(TWITCH_CATEGORY_PREFIX.length) : null;
  const category = useQuery({
    queryKey: ["category", slug],
    queryFn: () => (twitchSlug !== null ? getTwitchGame({ slug: twitchSlug }) : getCategory(slug)),
    staleTime: 2 * 60_000,
  });
  const language = useSettings((s) => s.browseLanguage);
  const setLanguage = (code: string | null) => updateSettings({ browseLanguage: code });
  const data = category.data;
  const twitchMatch = useQuery({
    queryKey: ["twitch-category-named", data?.name],
    queryFn: () => getTwitchGame({ name: data?.name ?? "" }),
    enabled: !onTwitch && !!data,
    staleTime: 10 * 60_000,
  }).data;
  const [chosen, setChosen] = useState<Platform>("kick");
  const platform: Platform = onTwitch ? "twitch" : twitchMatch ? chosen : "kick";
  const twitchGame = twitchSlug ?? twitchMatch?.slug.slice(TWITCH_CATEGORY_PREFIX.length);

  if (data === null) {
    return (
      <Panel>
        <div className="p-8">
          <Notice title={t("No category called “{slug}”", { slug: slug })}>{t("It may have been renamed. Find it in Browse.")}</Notice>
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-8 py-8">
        <Link
          href="/browse"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-fog transition-colors hover:text-paper"
        >
          <ArrowLeft animateOnHover animateOnTap className="size-3.5" />
          {t("Browse")}
        </Link>
        {category.error ? (
          <p className="text-[0.8125rem] text-fog">{describeError(category.error)}</p>
        ) : (
          <header className="flex gap-6">
            {data ? (
              <div className="aspect-[3/4] w-[132px] shrink-0 overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.06]">
                {data.bannerUrl && <img src={data.bannerUrl} alt="" draggable={false} className="size-full object-cover" />}
              </div>
            ) : (
              <Skeleton className="aspect-[3/4] w-[132px] shrink-0 rounded-xl" />
            )}
            <div className="flex min-w-0 flex-col justify-end gap-2 pb-1">
              {data ? (
                <>
                  {data.parent && (
                    <span className="w-fit rounded-full bg-raised px-2.5 py-0.5 text-2xs font-medium text-mist ring-1 ring-white/[0.04]">
                      {data.parent.icon} {data.parent.name}
                    </span>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-paper">{data.name}</h1>
                    {!onTwitch && <FollowCategory category={data} />}
                    {onTwitch && <SocialIcon platform="twitch" className="size-5 text-[#a970ff]" />}
                  </div>
                  <p className="text-[0.8125rem] text-mist">
                    <span className="font-semibold text-signal tabular">{formatViewers(data.viewers)}</span> {t("watching")}
                    {data.followers !== null && (
                      <>
                        <span className="text-fog"> · </span>
                        <span className="font-semibold text-paper tabular">{formatViewers(data.followers)}</span> {t("followers")}
                      </>
                    )}
                  </p>
                  {data.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {data.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-raised px-2.5 py-0.5 text-2xs font-medium text-mist ring-1 ring-white/[0.04]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {data.description && <p className="line-clamp-3 max-w-3xl text-xs leading-relaxed text-fog">{t(data.description)}</p>}
                </>
              ) : (
                <>
                  <Skeleton className="h-8 w-72" />
                  <Skeleton className="h-4 w-48" />
                </>
              )}
            </div>
          </header>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-paper">{t("Live channels")}</h2>
            {!onTwitch && twitchMatch && (
              <Segmented<Platform>
                label={t("Platform")}
                value={chosen}
                onChange={setChosen}
                options={[
                  { value: "kick", label: "Kick", icon: <KickMark className="h-3 w-auto fill-[#53FC18]" /> },
                  {
                    value: "twitch",
                    label: `Twitch · ${formatViewers(twitchMatch.viewers)}`,
                    icon: <SocialIcon platform="twitch" className="size-3.5 text-[#a970ff]" />,
                  },
                ]}
              />
            )}
          </div>
          <LanguageChips value={language} onChange={setLanguage} />
        </div>
        {data && (
          <LiveStreamList
            key={platform}
            platform={platform}
            categoryId={data.id}
            twitchGame={twitchGame}
            twitchGameId={onTwitch ? data.id : twitchMatch?.id}
            language={language}
          />
        )}
      </div>
    </Panel>
  );
}

/** Follow / Following, like on kick.com. Kick toggles, so the UI updates optimistically. */
export function FollowCategory({ category }: { category: CategoryDetail }) {
  const session = useKickSession((s) => s.status);
  const queryClient = useQueryClient();
  const key = ["category", category.slug];
  const toggle = useMutation({
    mutationFn: () => toggleCategoryFollow(category.slug),
    onMutate: () => {
      const previous = queryClient.getQueryData<CategoryDetail | null>(key);
      if (previous) {
        const followed = !previous.followed;
        const followers = previous.followers === null ? null : previous.followers + (followed ? 1 : -1);
        queryClient.setQueryData(key, { ...previous, followed, followers });
      }
      return { previous };
    },
    onError: (_error, _vars, context) => context?.previous && queryClient.setQueryData(key, context.previous),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
  if (session !== "connected") return null;
  return category.followed ? (
    <Button size="sm" onClick={() => toggle.mutate()} disabled={toggle.isPending} title={t("Unfollow this category")}>
      <Check animateOnHover animateOnTap className="size-3.5 text-signal" />
      {t("Following")}
    </Button>
  ) : (
    <Button size="sm" variant="primary" onClick={() => toggle.mutate()} disabled={toggle.isPending}>
      <Heart animateOnHover animateOnTap className="size-3.5" />
      {t("Follow")}
    </Button>
  );
}
