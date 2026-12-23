import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Play } from "@/components/animate-ui/icons/play";
import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { Skeleton } from "@/components/Skeleton";
import { useSettled } from "@/hooks/useSettled";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import type { ChannelVideo } from "@/kick/unofficial/channelMedia";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration } from "@/lib/format";
import { channelHref, isKickKey } from "@/lib/channelKey";
import { t } from "@/i18n";
import { ChannelAbout } from "./ChannelAbout";
import { useChannelVideos } from "./channelMediaQueries";
import { RecordingThumbnail, resumeSeconds, VideoRow, WatchedBar } from "./recordingParts";
import { useRecordingMenu } from "./recordingMenu";
import { useWebChannel } from "./useWebChannel";

/** Recordings are what an offline page is for: they wait only for someone flicking through channels to stop, not the usual SETTLE_MS. */
const RECORDINGS_SETTLE_MS = 400;
/** Recordings listed beside the main one; about its height. */
const MORE_RECORDINGS = 4;

/**
 * The top of an offline channel's page, in place of the player: the channel's own picture with its header (`children`) at the foot.
 * Without a picture, the avatar blurred to its colours.
 */
export function OfflineHero({ slug, avatarUrl, children }: { slug: string; avatarUrl: string | null; children: ReactNode }) {
  const about = useWebChannel(slug).data?.about;
  const picture = about?.offlineBannerUrl ?? about?.bannerUrl ?? null;
  const image = picture ?? avatarUrl;
  return (
    <div className="relative mx-auto flex h-[clamp(15rem,38cqh,25rem)] w-(--video-w) items-end overflow-hidden rounded-2xl bg-gradient-to-br from-raised to-ink ring-1 ring-white/[0.06] motion-safe:animate-[page-in_200ms_var(--ease-out-quick)] [[data-bp]_&]:mb-4">
      {image && (
        <img
          key={image}
          src={image}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className={cn("absolute inset-0 size-full object-cover", !picture && "scale-125 opacity-60 blur-3xl")}
        />
      )}
      {children && (
        <>
          <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-ink via-ink/70 to-transparent" />
          <div className="relative w-full px-4 pb-5">{children}</div>
        </>
      )}
    </div>
  );
}

/** What there is to do on an offline channel: finish a recording or play the latest one, and read about it. */
export function OfflineHome({
  slug,
  name,
  onAllVideos,
  fallback,
}: {
  slug: string;
  name: string;
  onAllVideos(): void;
  /** Shown on Twitch, which has no About to show, when no recording can be played. */
  fallback: ReactNode;
}) {
  const videos = useChannelVideos(slug, useSettled(slug, RECORDINGS_SETTLE_MS));
  const subAccess = useChannelMe(slug).data?.subAccess === true;
  const [now] = useState(Date.now);
  // The one the viewer hasn't finished comes first, else the latest; beside it the newest of the others.
  const { main, more } = useMemo(() => {
    // Twitch plays no sub-only recording here.
    const playable = (videos.data ?? []).filter((v) => !v.subOnly || (isKickKey(slug) && subAccess));
    const first = playable.find((v) => resumeSeconds(slug, v) > 0) ?? playable[0];
    return { main: first, more: playable.filter((v) => v !== first).slice(0, MORE_RECORDINGS) };
  }, [videos.data, slug, subAccess]);
  const listed = more.length > 0 || !main;
  const about = <ChannelAbout slug={slug} name={name} plain />;

  if (!main && !videos.isPending) return isKickKey(slug) ? about : fallback;
  return (
    // The columns follow the page's width (its size container): one, two, and the About beside them once there is room.
    <div className="grid items-start gap-x-8 gap-y-8 @min-[720px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @min-[1300px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
      {main ? <MainRecording slug={slug} video={main} now={now} /> : <Skeleton className="aspect-video w-full rounded-2xl" />}
      {listed && (
        <section className="min-w-0">
          <div className="mb-1 flex items-center justify-between gap-3 px-2">
            <h2 className="font-display text-base font-semibold tracking-[-0.01em]">{t("More recordings")}</h2>
            <button
              type="button"
              onClick={onAllVideos}
              className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-fog transition-colors duration-150 hover:bg-hover hover:text-paper"
            >
              {t("All videos")}
            </button>
          </div>
          <ul className="flex flex-col">
            {main
              ? more.map((video) => <VideoRow key={video.id} slug={slug} video={video} active={false} now={now} />)
              : Array.from({ length: MORE_RECORDINGS }, (_, i) => (
                  <li key={i} className="flex gap-3 p-2" aria-hidden>
                    <Skeleton className="aspect-video w-32 shrink-0 rounded-lg" />
                    <Skeleton className="h-3.5 flex-1" />
                  </li>
                ))}
          </ul>
        </section>
      )}
      <div className={cn("min-w-0 empty:hidden", listed && "@min-[720px]:col-span-full @min-[1300px]:col-span-1")}>{about}</div>
    </div>
  );
}

/** A recording as the page's main picture, with the way into it on the picture itself. */
function MainRecording({ slug, video, now }: { slug: string; video: ChannelVideo; now: number }) {
  const seconds = resumeSeconds(slug, video);
  const { onContextMenu, menu } = useRecordingMenu(slug, video);
  return (
    <>
      <Link
        onContextMenu={onContextMenu}
        href={`${channelHref(slug)}/videos/${video.id}`}
        className="group bp-card relative flex aspect-video min-w-0 items-end overflow-hidden rounded-2xl bg-raised ring-1 ring-white/[0.06] transition-shadow duration-150 outline-offset-4 hover:shadow-[var(--shadow-glow)]"
      >
        <span className="absolute inset-0">
          <RecordingThumbnail video={video} />
        </span>
        <span className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/90 via-black/55 to-transparent" />
        <span className="relative flex w-full flex-col items-start gap-1 p-5">
          <span className="line-clamp-2 font-display text-lg leading-snug font-semibold text-white">{video.title}</span>
          <span className="text-xs text-white/75 tabular">
            {[video.startedAt ? formatAgo(video.startedAt, now) : null, formatDuration(video.durationSeconds), video.category]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className={cn("mt-2 inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[0.8125rem]", KEY_BASE, KEY_PRIMARY)}>
            <Play className="size-4 fill-current" />
            {seconds > 0 ? t("Continue from {time}", { time: formatDuration(seconds) }) : t("Play recording")}
          </span>
        </span>
        <WatchedBar slug={slug} video={video} />
      </Link>
      {menu}
    </>
  );
}
