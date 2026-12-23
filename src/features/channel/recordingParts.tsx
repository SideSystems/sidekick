import { useState } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { channelHref } from "@/lib/channelKey";
import type { ChannelVideo } from "@/kick/unofficial/channelMedia";
import { leftLiveAt, resumePosition } from "@/features/player/resumePosition";
import { t } from "@/i18n";
import { useRecordingMenu } from "./recordingMenu";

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

/** A recording in a list: a small thumbnail with its title beside it. */
export function VideoRow({ slug, video, active, now }: { slug: string; video: ChannelVideo; active: boolean; now: number }) {
  const { onContextMenu, menu } = useRecordingMenu(slug, video);
  return (
    <li>
      <Link
        onContextMenu={onContextMenu}
        href={`${channelHref(slug)}/videos/${video.id}`}
        aria-current={active ? "page" : undefined}
        className={cn("group flex gap-3 rounded-lg p-2 transition-colors duration-150", active ? "bg-signal-soft" : "hover:bg-hover")}
      >
        <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-raised">
          <RecordingThumbnail video={video} />
          <WatchedBar slug={slug} video={video} />
          {video.durationSeconds > 0 && (
            <span className="absolute right-1 bottom-1 rounded-[3px] bg-black/75 px-1 font-mono text-[0.625rem] text-paper tabular">
              {formatDuration(video.durationSeconds)}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className={cn("line-clamp-2 text-xs leading-snug font-medium", active ? "text-signal" : "text-paper group-hover:text-signal")}>
            {video.title}
          </p>
          <p className="mt-1 truncate text-2xs text-fog">
            {[video.startedAt ? formatAgo(video.startedAt, now) : null, t("{count} views", { count: formatViewers(video.views) })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </Link>
      {menu}
    </li>
  );
}
