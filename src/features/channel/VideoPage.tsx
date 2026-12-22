import { useEffect, useState } from "react";
import { PlayerTopBar } from "@/features/bigpicture/PlayerTopBar";
import { Link } from "wouter";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Avatar } from "@/components/Avatar";
import { ErrorScene } from "@/components/ErrorScene";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import type { ChannelVideo } from "@/kick/unofficial/channelMedia";
import { VodPlayer } from "@/features/player/VodPlayer";
import { openClipCreator } from "@/features/clips/clipEditorStore";
import { useKickSession } from "@/features/auth/kickSession";
import { useChannelVideos, useStoryboard, useVideoSource } from "./channelMediaQueries";
import { VodChat } from "./VodChat";
import { useChannelIdentity } from "@/platforms/useChannelIdentity";
import { useQuery } from "@tanstack/react-query";
import { channelHref, isKickKey } from "@/lib/channelKey";
import { getTwitchVideo, SUB_ONLY } from "@/platforms/twitch/media";
import { t } from "@/i18n";
import { useUi } from "@/app/ui";
import { WindowControls } from "@/app/WindowControls";
import { useChatResize } from "./chatResize";

const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

/**
 * A past broadcast: the player sized like the live view, details under it,
 * and the channel's other recordings on the right where chat would be. `slug` is a channel key: a Twitch recording plays here too,
 * without chat replay and clipping (shortcut: Twitch's chat replay is its own GQL, add it if asked).
 */
export function VideoPage({ slug, id }: { slug: string; id: string }) {
  const videos = useChannelVideos(slug);
  const identity = useChannelIdentity(slug);
  const kick = isKickKey(slug);
  const session = useKickSession((s) => s.status);
  const [now] = useState(Date.now);
  const [playerVideo, setPlayerVideo] = useState<HTMLVideoElement | null>(null);
  const [tab, setTab] = useState<"chat" | "videos">(kick ? "chat" : "videos");
  const { width: chatWidth, dragging, grip } = useChatResize();
  const theater = useUi((s) => (s.theater || s.immersive) && !s.bigPicture);
  // Theatre hides the top bar, so the side header is the window's handle and carries its buttons (not in fullscreen).
  const framelessControls = useUi((s) => s.theater && !s.immersive && !s.bigPicture);
  const name = identity?.name ?? slug;
  // ?t=seconds: open at a moment (a clip's), not where the viewer stopped.
  // Hash navigation keeps the search for later pages, so it is read once and cleared.
  const [startAt] = useState(() => Number(new URLSearchParams(location.search).get("t")) || undefined);
  useEffect(() => {
    if (!location.search) return;
    const url = new URL(location.href);
    url.search = "";
    history.replaceState(history.state, "", url.href);
  }, []);
  const listed = videos.data?.find((v) => String(v.id) === id);
  // Twitch lists the latest broadcasts only; an older one (or a highlight) linked in chat is looked up by itself.
  const single = useQuery({
    queryKey: ["twitch-video", id],
    queryFn: () => getTwitchVideo(Number(id)),
    enabled: !kick && videos.isSuccess && !listed,
    staleTime: 5 * 60_000,
  });
  const video = listed ?? single.data ?? undefined;
  const source = useVideoSource(video, slug);
  const storyboard = useStoryboard(video?.recordingId).data ?? null;

  const notListed = kick ? videos.isSuccess && !video : single.isSuccess && !video;
  if (videos.error || single.error || source.error || source.missing || notListed) {
    const error = videos.error ?? single.error ?? source.error;
    return (
      <ErrorScene kind="not-found" action={<BackLink slug={slug} name={name} />}>
        {t("This video isn't available.")}{" "}
        {error
          ? describeError(error)
          : source.forbidden === SUB_ONLY
            ? t("It is for subscribers of the channel only.")
            : source.forbidden !== null
              ? t("Twitch won't play it here. It may be for subscribers only.")
              : kick && video?.subOnly
                ? t("It is for subscribers only. Sign in with Kick, and subscribe to the channel, to watch it.")
                : kick
                  ? t("Kick may have removed it, or it's older than the recordings Kick lists.")
                  : t("Twitch may have removed it.")}
      </ErrorScene>
    );
  }

  return (
    <div className={cn("flex h-full min-h-0 [--info-row:132px] [[data-bp]_&]:[--info-row:16px]", theater ? "gap-0" : "gap-3")}>
      <div className="relative min-w-0 flex-1 [--video-w:min(100cqw,calc((100cqh-var(--info-row))*16/9))] [container-type:size]">
        <div className={cn("absolute inset-0 [scrollbar-width:none]", theater ? "overflow-hidden" : "overflow-y-auto")}>
          <div className="flex flex-col items-center gap-4">
            <div
              className={cn(
                "overflow-hidden bg-black",
                theater ? "h-[100cqh] w-[100cqw]" : "aspect-video w-(--video-w) rounded-2xl ring-1 ring-white/[0.06]",
              )}
            >
              {video && source.src && (
                <VodPlayer
                  key={video.id}
                  src={source.src}
                  storyboard={storyboard}
                  resumeKey={String(video.id)}
                  // Its own volume: changing it must not change the live stream playing in the mini player.
                  ownSound
                  duckable
                  startAt={startAt}
                  title={video.title}
                  onVideo={setPlayerVideo}
                  onClip={
                    kick && session === "connected" && video.startedAt !== null
                      ? (at, duration) =>
                          openClipCreator(slug, {
                            kind: "recording",
                            startedAt: video.startedAt!,
                            at,
                            duration: duration || video.durationSeconds,
                          })
                      : undefined
                  }
                  top={<PlayerTopBar slug={slug} name={name} avatarUrl={identity?.avatarUrl ?? null} title={video.title} />}
                />
              )}
            </div>
            <div className={cn("w-(--video-w) px-1 [[data-bp]_&]:hidden", theater && "hidden")}>
              {video ? (
                <>
                  <h1 className="font-display text-lg leading-snug font-semibold tracking-[-0.01em]" data-selectable>
                    {video.title}
                  </h1>
                  <p className="mt-1 text-xs text-mist">
                    {[
                      video.startedAt ? dateFormat.format(video.startedAt) : null,
                      t("{count} views", { count: formatViewers(video.views) }),
                      video.durationSeconds ? formatDuration(video.durationSeconds) : null,
                      video.category,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <Link href={channelHref(slug)} className="group mt-3 inline-flex items-center gap-2.5 rounded-lg pr-2">
                    <Avatar src={identity?.avatarUrl ?? null} name={name} size={32} />
                    <span className="text-[0.8125rem] font-semibold text-paper transition-colors duration-150 group-hover:text-signal">
                      {name}
                    </span>
                  </Link>
                </>
              ) : (
                <div className="flex flex-col gap-2" aria-busy>
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-3.5 w-1/3" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="group/chat relative flex shrink-0" style={{ width: chatWidth }}>
        {grip}
        <aside
          aria-label={t("More from {name}", { name: name })}
          className={cn(
            "flex min-w-0 flex-1 flex-col overflow-hidden bg-graphite",
            !theater && "rounded-2xl ring-1 ring-white/[0.06] peer-hover:ring-signal-line",
            dragging && !theater && "ring-signal-line",
          )}
        >
          <div
            data-tauri-drag-region={framelessControls || undefined}
            className={cn("flex items-center justify-between gap-2 px-3", framelessControls ? "h-12 shrink-0" : "pt-3 pb-2")}
          >
            <div role="tablist" className="flex gap-1">
              {(kick ? (["chat", "videos"] as const) : (["videos"] as const)).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[0.8125rem] font-semibold transition-colors duration-150",
                    tab === id ? "bg-raised text-paper" : "text-fog hover:text-paper",
                  )}
                >
                  {id === "chat" ? t("Chat") : t("More from")}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 self-stretch">
              <BackLink slug={slug} name={name} compact />
              {framelessControls && (
                <div className="-mr-1 h-12 self-stretch">
                  <WindowControls />
                </div>
              )}
            </div>
          </div>
          {tab === "chat" && kick && (
            <VodChat slug={slug} userId={identity?.userId ?? null} startedAt={video?.startedAt ?? null} video={playerVideo} />
          )}
          <ul className={cn("min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2", tab === "chat" ? "hidden" : "flex")}>
            {videos.data
              ? videos.data.map((v) => <VideoRow key={v.id} slug={slug} video={v} active={v.id === video?.id} now={now} />)
              : Array.from({ length: 6 }, (_, i) => (
                  <li key={i} className="flex gap-3 p-2" aria-hidden>
                    <Skeleton className="aspect-video w-32 shrink-0 rounded-lg" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-3.5 w-full" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </li>
                ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

function BackLink({ slug, name, compact = false }: { slug: string; name: string; compact?: boolean }) {
  return (
    <Link
      href={channelHref(slug)}
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs text-fog transition-colors duration-150 hover:bg-hover hover:text-paper"
    >
      <ArrowLeft animateOnHover animateOnTap className="size-3.5" />
      {compact ? t("Channel") : t("Back to {name}", { name: name })}
    </Link>
  );
}

function RowThumbnail({ video }: { video: ChannelVideo }) {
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

function VideoRow({ slug, video, active, now }: { slug: string; video: ChannelVideo; active: boolean; now: number }) {
  return (
    <li>
      <Link
        href={`${channelHref(slug)}/videos/${video.id}`}
        aria-current={active ? "page" : undefined}
        className={cn("group flex gap-3 rounded-lg p-2 transition-colors duration-150", active ? "bg-signal-soft" : "hover:bg-hover")}
      >
        <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-raised">
          <RowThumbnail video={video} />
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
    </li>
  );
}
