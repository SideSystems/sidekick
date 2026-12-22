import { useState } from "react";
import { Link } from "wouter";
import { Play } from "@/components/animate-ui/icons/play";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration } from "@/lib/format";
import { channelHref, isKickKey } from "@/lib/channelKey";
import type { ChannelVideo } from "@/kick/unofficial/channelMedia";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { leftLiveAt, resumePosition } from "@/features/player/resumePosition";
import { useSettled } from "@/hooks/useSettled";
import { t } from "@/i18n";
import { useChannelVideos } from "./channelMediaQueries";

/** Seconds into a recording where the viewer stopped, in it or in the live stream it was made from; 0 when neither. */
export const resumeSeconds = (slug: string, video: ChannelVideo) => resumePosition(String(video.id), leftLiveAt(slug, video));

/** How far the viewer got, along the bottom edge of a recording's thumbnail. */
export function WatchedBar({ slug, video }: { slug: string; video: ChannelVideo }) {
  const seconds = resumeSeconds(slug, video);
  if (seconds === 0 || video.durationSeconds === 0) return null;
  return (
    <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
      <span className="block h-full bg-signal" style={{ width: `${Math.min(100, (seconds / video.durationSeconds) * 100)}%` }} />
    </span>
  );
}

export function RecordingThumbnail({ video }: { video: ChannelVideo }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? video.fallbackThumbnailUrl : video.thumbnailUrl;
  return src ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className="size-full object-cover"
    />
  ) : null;
}

/** An offline channel's newest recording that the viewer can play, over its offline picture. */
export function LatestRecording({ slug, className }: { slug: string; className?: string }) {
  const videos = useChannelVideos(slug, useSettled(slug)).data;
  const subAccess = useChannelMe(slug).data?.subAccess === true;
  const [now] = useState(Date.now);
  // Twitch plays no sub-only recording here.
  const video = videos?.find((v) => !v.subOnly || (isKickKey(slug) && subAccess));
  if (!video) return null;
  const seconds = resumeSeconds(slug, video);
  return (
    <Link
      href={`${channelHref(slug)}/videos/${video.id}`}
      className={cn(
        "group flex max-w-[min(26rem,calc(100%-2.5rem))] items-center gap-3 rounded-xl bg-black/80 p-1.5 pr-4 backdrop-blur-sm transition-colors duration-150 hover:bg-black/90",
        className,
      )}
    >
      <span className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-raised">
        <RecordingThumbnail video={video} />
        <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-paper">
          <Play className="size-5 fill-current" />
        </span>
        <WatchedBar slug={slug} video={video} />
      </span>
      <span className="min-w-0 text-left leading-tight">
        <span className="block text-2xs font-semibold text-signal">{seconds > 0 ? t("Continue watching") : t("Latest recording")}</span>
        <span className="mt-0.5 block truncate text-[0.8125rem] font-semibold text-paper">{video.title}</span>
        <span className="mt-0.5 block truncate text-2xs text-mist tabular">
          {[
            video.startedAt ? formatAgo(video.startedAt, now) : null,
            seconds > 0 ? `${formatDuration(seconds)} / ${formatDuration(video.durationSeconds)}` : formatDuration(video.durationSeconds),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    </Link>
  );
}
