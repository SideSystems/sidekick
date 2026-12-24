import { Link } from "wouter";
import { channelHref, keyOf } from "@/lib/channelKey";
import { Avatar } from "@/components/Avatar";
import { Notice } from "@/components/Notice";
import { StreamCardView } from "@/features/channel/StreamCardView";
import { describeError } from "@/kick/errors";
import type { LiveStream } from "@/kick/types";
import { useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { BigPicturePage, PageTitle, Shelf } from "./BigPictureParts";
import { t } from "@/i18n";

/** Following in Big Picture: who is live as big tiles, everyone else as faces. Following and unfollowing is done through the channel. */
export function BigPictureFollowing() {
  const follows = useAllFollows();
  const { snapshot, error } = useLiveFollows();
  const { streams } = snapshot;

  const live = follows
    .map((f) => streams.get(keyOf(f)))
    .filter((s): s is LiveStream => s !== undefined)
    .sort((a, b) => b.viewers - a.viewers);
  const offline = follows.filter((f) => !streams.has(keyOf(f))).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <BigPicturePage>
      <PageTitle
        title={t("Following")}
        subtitle={
          follows.length === 0 ? (
            t("Channels you follow show up here")
          ) : (
            <>
              <span className="font-semibold text-signal">{live.length}</span> {t("of")} {follows.length} {t("channels are live")}
            </>
          )
        }
      />
      {error && (
        <div className="mb-6">
          <Notice tone="error" title={t("Live status is out of date")}>
            {describeError(error)}
          </Notice>
        </div>
      )}
      {follows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-3xl bg-graphite p-10 ring-1 ring-white/[0.06]">
          <p className="font-display text-2xl font-semibold text-paper">{t("You are not following anyone yet")}</p>
          <p className="max-w-xl text-lg text-fog">
            {t("Press Ctrl+K to search for a channel and open it. Press I there to open the channel and follow it.")}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          <Shelf title={t("Live now")} count={live.length} columns="grid-cols-4">
            {live.length === 0 ? (
              <p className="col-span-full text-lg text-fog">{t("Nobody you follow is live right now.")}</p>
            ) : (
              live.map((stream) => <StreamCardView key={stream.userId} stream={stream} />)
            )}
          </Shelf>
          {offline.length > 0 && (
            <Shelf title={t("Offline")} count={offline.length} columns="grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]">
              {offline.map((f) => (
                <Link
                  key={keyOf(f)}
                  href={channelHref(keyOf(f))}
                  data-bp-round
                  className="flex flex-col items-center gap-2 rounded-xl p-2 text-center text-sm text-fog hover:text-paper"
                >
                  <Avatar src={f.avatarUrl} name={f.name} size={104} className="bp-face opacity-70 grayscale" />
                  <span className="w-full truncate">{f.name}</span>
                </Link>
              ))}
            </Shelf>
          )}
        </div>
      )}
    </BigPicturePage>
  );
}
