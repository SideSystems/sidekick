import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { ErrorScene } from "@/components/ErrorScene";
import { Skeleton } from "@/components/Skeleton";
import { describeError } from "@/kick/errors";
import { cn } from "@/lib/cn";
import { formatAgo, formatViewers } from "@/lib/format";
import { useUi } from "@/app/ui";
import { useKnownOffline } from "@/features/library/useLiveFollows";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { ChatPoppedOut } from "@/features/chat/ChatPoppedOut";
import { useChatPopout } from "@/features/chat/chatPopout";
import { useKeptBuffer } from "@/features/chat/ChatKeeper";
import { AmbientGlow } from "@/features/player/AmbientGlow";
import { EmbedPlayer } from "@/features/player/EmbedPlayer";
import { dockPlayer, undockPlayer } from "@/features/player/miniPlayer";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { PanelRightOpen } from "lucide-react";
import { barButtonClass } from "@/components/Popover";
import { WindowControls } from "@/app/WindowControls";
import type { ChannelIdentity } from "@/features/library/library";
import { ChannelInfoDialog } from "@/features/bigpicture/ChannelInfoDialog";
import { useChatResize } from "./chatResize";
import { ChannelHeader } from "./ChannelHeader";
import { ChannelMedia } from "./ChannelMedia";
import { useChannelVideos } from "./channelMediaQueries";
import { LatestRecording } from "./recordingParts";
import { useSettled } from "@/hooks/useSettled";
import { useWebChannel } from "./useWebChannel";
import { useChannel } from "./useChannel";
import { DROP_ATTR, MultiDropOverlay, tileTransitionName, usePlayerDropToMulti } from "@/features/multistream/channelDrag";
import { t } from "@/i18n";

/** Like the player's controls (NativePlayer CONTROLS_IDLE_MS). */
const CORNER_IDLE_MS = 2_500;

/**
 * Floating layout: video card with ambient glow, channel info beneath it, chat
 * as a soft panel. The video and info fill the first screen; scrolling leads
 * to About, Videos and Clips, like on kick.com. Theatre drops
 * the gutters so video and chat fill the window. Player and chat mount
 * immediately from the slug — neither waits for metadata.
 *
 * Offline, the player gives way to the channel page itself (like kick.com):
 * a banner, the header with followers and when they were last live, and the
 * sections. When the stream starts, the player comes back on its own.
 */
export function ChannelPage({ slug }: { slug: string }) {
  const { channel, identity } = useChannel(slug);
  // Until the channel's own data arrives, a followed channel the rail already shows as offline is not given a player to wait on.
  const live = useWebChannel(slug).data?.live;
  const knownOffline = useKnownOffline(slug);
  const offline = live === false || (live === undefined && knownOffline);
  // Big Picture always watches in the theatre; the other sections of the channel are opened through the channel (see ChannelInfoDialog).
  const bigPicture = useUi((s) => s.bigPicture);
  const theaterSetting = useUi((s) => s.theater || s.immersive || s.bigPicture);
  const theater = theaterSetting && !offline;
  const autoplay = useSettings((s) => s.autoplay);
  const embedPlayer = useSettings((s) => s.embedPlayer);
  // Big Picture keeps its chat (its own settings hide it there).
  const chatHidden = useSettings((s) => s.chatHidden) && !bigPicture;
  const glowRef = useRef<HTMLDivElement>(null);
  usePlayerDropToMulti(slug);

  if (channel.data === null) {
    return (
      <ErrorScene kind="not-found">
        {t("No channel called “")}
        {slug}
        {t("”. Check the spelling, or search with Ctrl+K.")}
      </ErrorScene>
    );
  }

  // Big Picture, offline: the channel's header stays at the top while the page scrolls under it, with a way back.
  const stickyHeader = bigPicture && offline;
  const headerBody = (
    <div className={cn("relative", stickyHeader ? "min-w-0 flex-1" : "w-(--video-w)")}>
      {channel.data && identity ? (
        <ChannelHeader channel={channel.data} identity={identity} offlineDetail={offline ? <OfflineDetail slug={slug} /> : null} />
      ) : channel.error ? (
        <p className="px-1 text-xs text-fog">
          {t("Channel details unavailable.")} {describeError(channel.error)}
        </p>
      ) : (
        <HeaderSkeleton />
      )}
    </div>
  );
  const header =
    !theater &&
    (stickyHeader ? (
      <div className="sticky top-0 z-20 w-full bg-gradient-to-b from-ink via-ink/90 to-ink/60 backdrop-blur-xl">
        <div className="mx-auto flex w-(--video-w) items-center gap-5 py-3">
          <BackButton />
          {headerBody}
        </div>
      </div>
    ) : (
      headerBody
    ));

  return (
    // --info-row: height reserved under the video for the channel info (row + gap).
    // --video-w: the largest 16:9 width that leaves room for it, in the size
    // container below (so video, info and About share one width). 12px gutters
    // keep hover glows on the cards clear of the rail.
    <div className={cn("flex h-full min-h-0 [--info-row:96px]", theater ? "gap-0" : "gap-3")}>
      <div
        className={cn(
          "relative min-w-0 flex-1",
          theater
            ? "flex flex-col"
            : offline
              ? "[--video-w:calc(100cqw-24px)] [container-type:size]"
              : "[--video-w:min(calc(100cqw-24px),calc((100cqh-var(--info-row))*16/9))] [container-type:size]",
        )}
      >
        {/* The glow sits under the scrolling layer, which would clip it, at the
            video's position at the top; scrolling moves it up with the video. */}
        {!theater && !embedPlayer && !offline && (
          <div
            ref={glowRef}
            aria-hidden
            className="pointer-events-none absolute top-0 left-1/2 aspect-video w-(--video-w) -translate-x-1/2 will-change-transform"
          >
            <AmbientGlow />
          </div>
        )}
        <div
          onScroll={
            theater ? undefined : (e) => glowRef.current?.style.setProperty("transform", `translateY(${-e.currentTarget.scrollTop}px)`)
          }
          className={cn(theater ? "contents" : "absolute inset-0 overflow-y-auto [scrollbar-width:none]")}
        >
          {/* One child for the smooth scroller to measure: it follows its first child's size, and the media list below grows after loading. */}
          <div className={cn(theater && "contents")}>
            <div className={cn(theater || stickyHeader ? "contents" : "flex flex-col items-center gap-4")}>
              {offline ? (
                <OfflineBanner slug={slug} name={identity?.name ?? slug} />
              ) : (
                <div
                  className={cn("relative", theater ? "size-full" : "aspect-video w-(--video-w)")}
                  style={{ viewTransitionName: tileTransitionName(slug) }}
                  {...{ [DROP_ATTR]: "player" }}
                >
                  {/* On the way to the video: see-through while mpv draws under the page; its rounding is the video's (videoHole.ts). */}
                  <div
                    data-hole-path
                    className={cn("relative size-full overflow-hidden bg-black", !theater && "rounded-2xl ring-1 ring-white/[0.06]")}
                  >
                    {embedPlayer ? <EmbedPlayer slug={slug} autoplay={autoplay} /> : <PlayerSlot slug={slug} />}
                    <MultiDropOverlay
                      id="player"
                      current={{ key: slug.toLowerCase(), name: identity?.name ?? slug, avatarUrl: identity?.avatarUrl ?? null }}
                    />
                  </div>
                </div>
              )}
              {header}
            </div>
            {!theater && (
              <div className="mx-auto w-(--video-w) pt-6 pb-24 [[data-bp]_&]:pt-10">
                {channel.data !== undefined || channel.error ? <ChannelMedia slug={slug} name={identity?.name ?? slug} /> : null}
              </div>
            )}
          </div>
        </div>
        {chatHidden && theater && <TheaterWindowControls />}
      </div>
      {chatHidden && !theater && (
        // Where the chat was, beside the player: the way back to it.
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => updateSettings({ chatHidden: false })}
            aria-label={t("Show chat")}
            title={t("Show chat")}
            className={barButtonClass(false)}
          >
            <PanelRightOpen className="size-[17px]" />
          </button>
        </div>
      )}
      {!chatHidden && (
        <ChatColumn slug={slug} identity={identity} theater={theater} kept={!embedPlayer && !offline} seeThrough={bigPicture && theater} />
      )}
      {bigPicture && <ChannelInfoDialog slug={slug} channel={channel.data} identity={identity} />}
    </div>
  );
}

/**
 * Where the app-wide player shows on this page. Leaving the page hands it to
 * the mini player (see miniPlayer.ts), so the stream never reloads.
 */
export function PlayerSlot({ slug }: { slug: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    dockPlayer(slug, slot);
    return () => undockPlayer(slot);
  }, [slug]);
  return <div ref={ref} className="size-full" />;
}

/** Stands in for the player while offline: the channel's offline banner. */
function OfflineBanner({ slug, name }: { slug: string; name: string }) {
  const about = useWebChannel(slug).data?.about;
  const image = about?.offlineBannerUrl ?? about?.bannerUrl ?? null;
  return (
    <div className="relative mx-auto h-40 w-(--video-w) overflow-hidden [[data-bp]_&]:mb-4 [[data-bp]_&]:h-72 rounded-2xl bg-gradient-to-br from-raised to-ink ring-1 ring-white/[0.06] motion-safe:animate-[page-in_200ms_var(--ease-out-quick)]">
      {image && <img src={image} alt="" draggable={false} className="size-full object-cover" />}
      <div className="absolute inset-0 bg-gradient-to-r from-black/50 via-transparent to-transparent" />
      <div className="absolute top-5 left-5 flex items-center gap-3 rounded-xl bg-black/80 px-4 py-3 backdrop-blur-sm">
        <span className="rounded-[4px] bg-paper px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-ink">{t("OFFLINE")}</span>
        <span className="font-display text-lg font-semibold tracking-[-0.01em] text-paper">
          {name} {t("is offline")}
        </span>
      </div>
      <LatestRecording key={slug} slug={slug} className="absolute bottom-3 left-5" />
    </div>
  );
}

/** "18.7K followers · Last live 16 hours ago" — the offline header line. */
function OfflineDetail({ slug }: { slug: string }) {
  const followers = useWebChannel(slug).data?.about.followers ?? null;
  const latest = useChannelVideos(slug, useSettled(slug)).data?.[0];
  const [now] = useState(Date.now);
  const lastLive = latest?.startedAt ? latest.startedAt + latest.durationSeconds * 1000 : null;
  return (
    <>
      {followers !== null && (
        <>
          <span className="font-semibold text-signal tabular">{formatViewers(followers)}</span> {t("followers")}
        </>
      )}
      {followers !== null && lastLive !== null && <span className="text-fog"> · </span>}
      {lastLive !== null && (
        <>
          {t("Last live")} {formatAgo(lastLive, now)}
        </>
      )}
    </>
  );
}

/** Back to where the user came from, as a round button for the keyboard. */
function BackButton() {
  const [, navigate] = useLocation();
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? window.history.back() : navigate("/"))}
      aria-label={t("Back")}
      title={t("Back (Backspace)")}
      data-bp-round
      className="flex size-12 shrink-0 items-center justify-center rounded-full bg-raised text-mist ring-1 ring-white/[0.07] hover:text-paper"
    >
      <ArrowLeft className="size-5" />
    </button>
  );
}

function HeaderSkeleton() {
  return (
    <div className="flex items-center gap-4 px-1" aria-busy>
      <Skeleton className="size-12 rounded-full" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-3.5 w-80" />
      </div>
    </div>
  );
}

/**
 * Theatre with the chat hidden: the chat's header carried the window's buttons and its own, so the way back to the chat and the
 * window's buttons stay in the window's corner over the video, looking like the window's buttons. Like the player's controls they
 * show while the mouse moves and fade when it rests (never while it is on them).
 */
export function TheaterWindowControls() {
  const show = useUi((s) => s.theater && !s.immersive && !s.bigPicture);
  const [awake, setAwake] = useState(true);
  const hovered = useRef(false);
  useEffect(() => {
    if (!show) return;
    let timer = setTimeout(() => setAwake(false), CORNER_IDLE_MS);
    const onMove = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => !hovered.current && setAwake(false), CORNER_IDLE_MS);
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
    };
  }, [show]);
  if (!show) return null;
  return (
    // pr-3: WindowControls pulls itself 12px right, into the padding of the bars it usually sits in.
    <div
      onPointerEnter={() => (hovered.current = true)}
      onPointerLeave={() => (hovered.current = false)}
      onFocus={() => setAwake(true)}
      className={cn(
        "fixed top-0 right-0 z-50 flex h-12 items-stretch rounded-bl-xl bg-gradient-to-l from-black/70 via-black/50 to-transparent pl-6 pr-3 transition-opacity duration-150",
        awake ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <button
        type="button"
        onClick={() => updateSettings({ chatHidden: false })}
        aria-label={t("Show chat")}
        title={t("Show chat")}
        className="flex h-full w-12 items-center justify-center text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
      >
        <PanelRightOpen className="size-4" />
      </button>
      <WindowControls />
    </div>
  );
}

/** Resizable chat column. Width updates locally while dragging and persists on release. */
function ChatColumn({
  slug,
  identity,
  theater,
  kept,
  seeThrough = false,
}: {
  slug: string;
  identity: ChannelIdentity | null;
  theater: boolean;
  /** Our own player is here, so the keeper holds this chat; with the embed or offline nobody keeps it and the panel opens its own. */
  kept: boolean;
  /** Big Picture theatre: the chat stays beside the video on plain black, with no edge of its own. */
  seeThrough?: boolean;
}) {
  // Next to the page's backdrop and the video's glow, not on a card of its own.
  const plain = useSettings((s) => !s.chatBackground) && !theater;
  const { width, dragging, grip } = useChatResize();
  const poppedOut = useChatPopout((s) => s.slug === slug.toLowerCase());
  // While the app's player is on this channel, the keeper holds the chat (see ChatKeeper), so it survives a visit elsewhere.
  const keptBuffer = useKeptBuffer(slug);

  return (
    <div className="group/chat relative flex shrink-0" style={{ width }} data-bp-zone="chat">
      {/* A grip on the chat's edge; hovering or dragging it also lights the chat's own (rounded) outline. */}
      {grip}
      {/* Without a card, a hairline on the chat's edge takes the place of its outline, and lights up with the grip. */}
      {plain && (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-[6%] -left-px w-px bg-gradient-to-b from-transparent to-transparent opacity-0 transition-[opacity,background-color] duration-300 group-hover/chat:opacity-100",
            dragging ? "via-signal-line opacity-100" : "via-white/10 peer-hover:via-signal-line",
          )}
        />
      )}
      <div
        className={cn(
          "min-w-0 flex-1 overflow-hidden transition-[box-shadow,border-color] duration-150",
          seeThrough
            ? "bg-black [&_section[aria-label=Chat]]:bg-black"
            : theater
              ? "border-l border-white/[0.05] peer-hover:border-signal-line"
              : !plain && "rounded-2xl ring-1 ring-white/[0.06] peer-hover:ring-signal-line",
          dragging && (theater ? "border-signal-line" : !plain && "ring-signal-line"),
        )}
      >
        {poppedOut ? (
          <ChatPoppedOut slug={slug} />
        ) : (
          <ChatPanel key={slug} slug={slug} identity={identity} plain={plain} buffer={kept ? keptBuffer : undefined} />
        )}
      </div>
    </div>
  );
}
