import { useState } from "react";
import { keyOf } from "@/lib/channelKey";
import { ArrowDownWideNarrow, Plus } from "lucide-react";
import { X } from "@/components/animate-ui/icons/x";
import { Star } from "@/components/animate-ui/icons/star";
import { useUi } from "@/app/ui";
import { BigPictureFollowing } from "@/features/bigpicture/BigPictureFollowing";
import { Panel } from "@/components/Panel";
import { Notice } from "@/components/Notice";
import { Popover } from "@/components/Popover";
import { StreamCardView } from "@/features/channel/StreamCardView";
import { Figure, FilterField, PageHeader, SectionTitle, Segmented } from "@/components/PageKit";
import { describeError } from "@/kick/errors";
import { AddChannelForm } from "@/features/library/AddChannelForm";
import { useFavorites } from "@/features/library/favorites";
import { isSyncedTwitchFollow, unfollow, useLibrary, useAllFollows } from "@/features/library/library";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { FollowSyncLine } from "@/features/library/FollowSyncNotice";
import { t } from "@/i18n";
import { OfflineTile } from "./OfflineTile";

type Show = "all" | "live" | "offline" | "favorites";
type Sort = "viewers" | "name";

export function FollowingPage() {
  const bigPicture = useUi((s) => s.bigPicture);
  return bigPicture ? <BigPictureFollowing /> : <RegularFollowingPage />;
}

/** Everyone followed: the live ones as stream cards, the rest as small tiles, with a name filter and a few views. */
function RegularFollowingPage() {
  const follows = useAllFollows();
  const source = useLibrary((s) => s.source);
  const favorites = useFavorites((s) => s.slugs);
  const { snapshot, error } = useLiveFollows();
  const { streams } = snapshot;
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("viewers");

  const needle = query.trim().toLowerCase();
  const isFavorite = (f: ChannelIdentity) => favorites.includes(keyOf(f));
  const byName = (a: ChannelIdentity, b: ChannelIdentity) => a.name.localeCompare(b.name);
  const matching = follows.filter((f) => !needle || f.name.toLowerCase().includes(needle) || f.slug.includes(needle));
  const inView = show === "favorites" ? matching.filter(isFavorite) : matching;
  const live = inView
    .filter((f) => streams.has(keyOf(f)))
    .sort((a, b) => (sort === "name" ? byName(a, b) : (streams.get(keyOf(b))?.viewers ?? 0) - (streams.get(keyOf(a))?.viewers ?? 0)));
  const offline = inView.filter((f) => !streams.has(keyOf(f))).sort(byName);
  const liveTotal = follows.filter((f) => streams.has(keyOf(f))).length;

  return (
    <Panel>
      <PageHeader
        title={t("Following")}
        summary={
          <>
            <Figure value={liveTotal} label={t("live")} live />
            <Figure value={follows.length} label={t("channels")} />
            <span>{source === "kick" ? t("Synced with your Kick account") : t("Saved in this app")}</span>
          </>
        }
        tools={
          <>
            <FilterField value={query} onChange={setQuery} placeholder={t("Filter who you follow")} />
            <Popover
              label={t("Add a channel")}
              className="w-[340px] p-3"
              trigger={() => (
                <span className="flex h-9 items-center gap-1.5 rounded-full bg-paper px-4 text-[0.8125rem] font-semibold text-ink transition-opacity hover:opacity-90">
                  <Plus className="size-4" />
                  {t("Add a channel")}
                </span>
              )}
            >
              {() => <AddChannelForm autoFocus />}
            </Popover>
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented<Show>
            label={t("Show")}
            value={show}
            onChange={setShow}
            options={[
              { value: "all", label: t("All"), count: follows.length },
              { value: "live", label: t("Live"), count: liveTotal },
              { value: "offline", label: t("Offline"), count: follows.length - liveTotal },
              { value: "favorites", label: t("Favorites"), icon: <Star className="size-3.5" />, count: follows.filter(isFavorite).length },
            ]}
          />
          <button
            type="button"
            onClick={() => setSort(sort === "viewers" ? "name" : "viewers")}
            className="flex h-9 items-center gap-2 rounded-lg px-3 text-[0.8125rem] text-mist ring-1 ring-white/[0.07] transition-colors hover:bg-hover hover:text-paper"
          >
            <ArrowDownWideNarrow className="size-4" />
            {sort === "viewers" ? t("By viewers") : t("By name")}
          </button>
        </div>
      </PageHeader>

      <div className="flex flex-col gap-8 px-8 pb-8">
        <FollowSyncLine />
        {error && (
          <Notice tone="error" title={t("Live status is out of date")}>
            {describeError(error)}
          </Notice>
        )}

        {follows.length === 0 ? (
          <div className="flex max-w-md flex-col gap-3">
            <p className="text-[0.8125rem] text-mist">{t("You don't follow anyone yet. Add a channel by its name or link.")}</p>
            <AddChannelForm />
          </div>
        ) : inView.length === 0 ? (
          <p className="text-[0.8125rem] text-fog">
            {needle ? t("Nobody you follow matches “{query}”.", { query: query.trim() }) : t("Nothing here yet.")}
          </p>
        ) : (
          <>
            {show !== "offline" && (
              <section className="flex flex-col gap-4">
                <SectionTitle count={live.length}>{t("Live")}</SectionTitle>
                {live.length === 0 ? (
                  <p className="text-xs text-fog">{t("Nobody you follow is live.")}</p>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-5 gap-y-7">
                    {live.map((f) => {
                      const stream = streams.get(keyOf(f));
                      return stream && <StreamCardView key={keyOf(f)} stream={{ ...stream, avatarUrl: stream.avatarUrl ?? f.avatarUrl }} />;
                    })}
                  </div>
                )}
              </section>
            )}
            {show !== "live" && offline.length > 0 && (
              <section className="flex flex-col gap-4">
                <SectionTitle count={offline.length}>{t("Offline")}</SectionTitle>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
                  {offline.map((f) => (
                    <OfflineTile
                      key={keyOf(f)}
                      channel={f}
                      // A follow synced from the Twitch account can only be ended on twitch.tv.
                      action={!isSyncedTwitchFollow(keyOf(f)) && <Unfollow follow={f} />}
                    />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/** Ends the follow, from its tile; shown while the tile is hovered. */
function Unfollow({ follow }: { follow: ChannelIdentity }) {
  return (
    <button
      type="button"
      onClick={() => void unfollow(keyOf(follow)).catch(() => undefined)}
      aria-label={t("Unfollow {slug}", { slug: follow.slug })}
      title={t("Unfollow")}
      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-fog opacity-0 transition-opacity group-hover:opacity-100 hover:bg-hover hover:text-alert focus-visible:opacity-100"
    >
      <X animateOnHover animateOnTap className="size-3.5" />
    </button>
  );
}
