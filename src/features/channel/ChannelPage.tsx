import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { ErrorScene } from "@/components/ErrorScene";
import { Skeleton } from "@/components/Skeleton";
import { describeError } from "@/kick/errors";
import { cn } from "@/lib/cn";
import { formatAgo, formatViewers } from "@/lib/format";
import { useUi } from "@/app/ui";
import { useSideTheme } from "@/app/side/sideTheme";
import { holeClip } from "@/features/player/videoHole";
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
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { ChannelInfoDialog } from "@/features/bigpicture/ChannelInfoDialog";
import { CHAT_BELOW_PAGE, useChatBelow, useChatResize } from "./chatResize";
import { ChannelHeader } from "./ChannelHeader";
import { ChannelMedia } from "./ChannelMedia";
import { useChannelVideos } from "./channelMediaQueries";
import { OfflineHero } from "./OfflineChannel";
import { useSettled } from "@/hooks/useSettled";
import { useWebChannel } from "./useWebChannel";
import { useChannel } from "./useChannel";
import { DROP_ATTR, MultiDropOverlay, tileTransitionName, usePlayerDropToMulti } from "@/features/multistream/channelDrag";
import { ChannelLayout } from "@/features/partners/layout/ChannelLayout";
import { paintProps, type Paint } from "@/features/partners/layout/paint";
import { ownFiles, useOwnPictures } from "@/features/partners/layout/pictures";
import { paintChannel, useChannelLook } from "@/features/partners/layout/useChannelLook";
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
  const below = useChatBelow();
  const glowRef = useRef<HTMLDivElement>(null);
  usePlayerDropToMulti(slug);
  const chatCard = useSettings((s) => s.chatBackground) || theater;
  const { look } = useChannelLook(slug);
  useOwnPictures(bigPicture ? [] : ownFiles(look));
  // Big Picture keeps the viewer's look; in the theatre only the chat is seen.
  const { page, chat: chatPaint } = bigPicture ? {} : paintChannel(theater ? { chat: look.chat } : look, !chatCard);
  // Not on the player: its controls lie on the picture, whatever the page looks like.
  const pageProps = page && paintProps(page);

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
    <div {...pageProps} className={cn("relative", stickyHeader ? "min-w-0 flex-1" : offline ? "w-full" : "w-(--video-w)")}>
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
    <div className={cn("relative flex h-full min-h-0 [--info-row:96px]", theater ? "gap-0" : "gap-3", below && CHAT_BELOW_PAGE)}>
      {page?.background && <PageBackground background={page.background} />}
      <div
        className={cn(
          "relative min-h-0 min-w-0 flex-1",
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
                <div {...pageProps} className="contents">
                  <OfflineHero slug={slug} avatarUrl={identity?.avatarUrl ?? null}>
                    {!stickyHeader && header}
                  </OfflineHero>
                </div>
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
              {(!offline || stickyHeader) && header}
            </div>
            {!theater && (
              <div {...pageProps} className="mx-auto w-(--video-w) pt-6 pb-24 [[data-bp]_&]:pt-10">
                <ChannelLayout slug={slug} live={!offline} page={page} />
                {channel.data !== undefined || channel.error ? (
                  <ChannelMedia slug={slug} name={identity?.name ?? slug} offline={offline} />
                ) : null}
              </div>
            )}
          </div>
        </div>
        {(chatHidden || below) && theater && <TheaterWindowControls chatHidden={chatHidden} />}
      </div>
      {chatHidden && !theater && (
        // Where the chat was, beside the player: the way back to it.
        <div className={cn("shrink-0", below && "self-end")}>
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
        <ChatColumn
          slug={slug}
          identity={identity}
          theater={theater}
          kept={!embedPlayer && !offline}
          seeThrough={bigPicture && theater}
          paint={chatPaint}
        />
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
 * Theatre with the chat hidden or under the video: beside it, the chat's header carries the window's buttons, so here they (and the way
 * back to a hidden chat) stay in the window's corner over the video, looking like the window's buttons. Like the player's controls they
 * show while the mouse moves and fade when it rests (never while it is on them).
 */
export function TheaterWindowControls({ chatHidden }: { chatHidden: boolean }) {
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
      {chatHidden && (
        <button
          type="button"
          onClick={() => updateSettings({ chatHidden: false })}
          aria-label={t("Show chat")}
          title={t("Show chat")}
          className="flex h-full w-12 items-center justify-center text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
        >
          <PanelRightOpen className="size-4" />
        </button>
      )}
      <WindowControls />
    </div>
  );
}

/**
 * The partner's background under the whole page, up to the window's edges; the page scrolls over it. It lies over the theme's own
 * picture and under the player, around whose video it is cut (videoHole.ts).
 */
function PageBackground({ background }: { background: string }) {
  const side = useSideTheme();
  return (
    <div
      ref={holeClip}
      aria-hidden
      className={cn("pointer-events-none absolute top-0 -right-3 -bottom-3 -z-10 rounded-tl-3xl", side ? "-left-3" : "left-0")}
      style={{ background }}
    />
  );
}

/** Resizable chat column. Width updates locally while dragging and persists on release. */
function ChatColumn({
  slug,
  identity,
  theater,
  kept,
  seeThrough = false,
  paint,
}: {
  slug: string;
  identity: ChannelIdentity | null;
  theater: boolean;
  /** Our own player is here, so the keeper holds this chat; with the embed or offline nobody keeps it and the panel opens its own. */
  kept: boolean;
  /** Big Picture theatre: the chat stays beside the video on plain black, with no edge of its own. */
  seeThrough?: boolean;
  /** The partner's colours of the chat. */
  paint?: Paint;
}) {
  // Next to the page's backdrop and the video's glow, not on a card of its own.
  const plain = useSettings((s) => !s.chatBackground) && !theater && !paint?.background;
  const { style: colors, ...colorData } = paint ? paintProps(paint) : {};
  const { style, dragging, grip, below } = useChatResize({ theater });
  const poppedOut = useChatPopout((s) => s.slug === slug.toLowerCase());
  // While the app's player is on this channel, the keeper holds the chat (see ChatKeeper), so it survives a visit elsewhere.
  const keptBuffer = useKeptBuffer(slug);

  return (
    <div className="group/chat relative flex shrink-0" style={style} data-bp-zone="chat">
      {/* A grip on the chat's edge; hovering or dragging it also lights the chat's own (rounded) outline. */}
      {grip}
      {/* Without a card, a hairline on the chat's edge takes the place of its outline, and lights up with the grip. */}
      {plain && (
        <div
          aria-hidden
          className={cn(
            below ? "inset-x-[6%] -top-px h-px bg-gradient-to-r" : "inset-y-[6%] -left-px w-px bg-gradient-to-b",
            "pointer-events-none absolute from-transparent to-transparent opacity-0 transition-[opacity,background-color] duration-300 group-hover/chat:opacity-100",
            dragging ? "via-signal-line opacity-100" : "via-white/10 peer-hover:via-signal-line",
          )}
        />
      )}
      <div
        {...colorData}
        style={{ ...colors, background: paint?.background }}
        className={cn(
          "min-w-0 flex-1 overflow-hidden transition-[box-shadow,border-color] duration-150",
          seeThrough
            ? "bg-black [&_section[aria-label=Chat]]:bg-black"
            : theater
              ? cn(below ? "border-t" : "border-l", "border-white/[0.05] peer-hover:border-signal-line")
              : !plain && "rounded-2xl ring-1 ring-white/[0.06] peer-hover:ring-signal-line",
          dragging && (theater ? "border-signal-line" : !plain && "ring-signal-line"),
        )}
      >
        {poppedOut ? (
          <ChatPoppedOut slug={slug} />
        ) : (
          <ChatPanel key={slug} slug={slug} identity={identity} plain={plain} buffer={kept ? keptBuffer : undefined} topRight={!below} />
        )}
      </div>
    </div>
  );
}
