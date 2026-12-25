import { openExternal } from "@/lib/open";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { AmbientGlow } from "@/features/player/AmbientGlow";
import { PlayerSlot, TheaterWindowControls } from "./ChannelPage";
import { useEffect } from "react";
import { ExternalLink, Gift, Heart, HeartOff, PanelRightOpen } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { ErrorScene } from "@/components/ErrorScene";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { PlatformMark } from "@/components/PlatformMark";
import { barButtonClass } from "@/components/Popover";
import { Skeleton } from "@/components/Skeleton";
import { KEY_BASE, KEY_GHOST, KEY_ON, KEY_PRIMARY } from "@/components/buttonStyles";
import { useUi } from "@/app/ui";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { channelKey } from "@/lib/channelKey";
import { follow, followKeyOf, isSyncedTwitchFollow, recordWatch, unfollow, useAllFollows } from "@/features/library/library";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { ChatPoppedOut } from "@/features/chat/ChatPoppedOut";
import { useChatPopout } from "@/features/chat/chatPopout";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useTwitchChannel, type TwitchChannel } from "@/platforms/twitch/channel";
import { getTwitchChannelDrops } from "@/platforms/twitch/drops";
import { useTwitchWindow, watchOnTwitch } from "@/platforms/twitch/web";
import { isActiveCampaign } from "@/kick/unofficial/drops";
import { duckLiveAudio } from "@/features/player/playbackStats";
import { DropsLink } from "./ChannelHeader";
import { CHAT_BELOW_PAGE, useChatBelow, useChatResize } from "./chatResize";
import { ChannelMedia } from "./ChannelMedia";
import { OfflineHero } from "./OfflineChannel";
import { DROP_ATTR, MultiDropOverlay, tileTransitionName, usePlayerDropToMulti } from "@/features/multistream/channelDrag";
import { t } from "@/i18n";

const ACTION = `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg text-[0.8125rem] ${KEY_BASE} disabled:opacity-60`;

/**
 * A Twitch channel, laid out like a Kick channel's page (ChannelPage): the video card at the largest 16:9 that leaves room for the
 * channel's line under it, theatre mode, the resizable chat beside it, and its past broadcasts and clips under it. Kick-only parts
 * (rewind, KICKs, About) are not here.
 */
export function TwitchChannelPage({ login }: { login: string }) {
  const name = login.toLowerCase();
  const key = channelKey("twitch", name);
  const channel = useTwitchChannel(name);
  const chatHidden = useSettings((s) => s.chatHidden);
  const identity = channel.data?.identity;
  const below = useChatBelow();
  const glowRef = useRef<HTMLDivElement>(null);
  const offline = channel.data?.stream === null;
  // As on a Kick channel: an offline channel shows its page, not an empty theatre.
  const theater = useUi((s) => s.theater || s.immersive || s.bigPicture) && !offline;
  usePlayerDropToMulti(key);

  // The Twitch window plays this channel with sound, so the player here is silent meanwhile. Other channels are not.
  const inTwitchWindow = useTwitchWindow((s) => s.watching === name);
  useEffect(() => (inTwitchWindow ? duckLiveAudio() : undefined), [inTwitchWindow]);

  useEffect(() => {
    if (identity) recordWatch(identity);
  }, [identity]);

  if (channel.data === null) {
    return (
      <ErrorScene kind="not-found">
        {t("No Twitch channel called “")}
        {login}
        {t("”. Check the spelling.")}
      </ErrorScene>
    );
  }

  return (
    <div className={cn("flex h-full min-h-0 [--info-row:96px]", theater ? "gap-0" : "gap-3", below && CHAT_BELOW_PAGE)}>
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
        {!theater && !offline && (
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
            <div className={cn(theater ? "contents" : "flex flex-col items-center gap-4")}>
              {offline && channel.data ? (
                <OfflineHero slug={key} avatarUrl={channel.data.identity.avatarUrl}>
                  <Header login={name} channel={channel.data} />
                </OfflineHero>
              ) : (
                <div
                  className={cn("relative", theater ? "size-full" : "aspect-video w-(--video-w)")}
                  style={{ viewTransitionName: tileTransitionName(key) }}
                  {...{ [DROP_ATTR]: "player" }}
                >
                  <div className={cn("relative size-full overflow-hidden bg-black", !theater && "rounded-2xl ring-1 ring-white/[0.06]")}>
                    <PlayerSlot slug={key} />
                    <MultiDropOverlay id="player" current={{ key, name: identity?.name ?? name, avatarUrl: identity?.avatarUrl ?? null }} />
                  </div>
                </div>
              )}
              {!theater && !offline && (
                <div className="w-(--video-w)">{channel.data ? <Header login={name} channel={channel.data} /> : <HeaderSkeleton />}</div>
              )}
            </div>
            {!theater && channel.data && (
              <div className="mx-auto w-(--video-w) pt-6 pb-24 [[data-bp]_&]:pt-10">
                <ChannelMedia slug={key} name={channel.data.identity.name} offline={offline} />
              </div>
            )}
          </div>
        </div>
        {(chatHidden || below) && theater && <TheaterWindowControls chatHidden={chatHidden} />}
      </div>
      {chatHidden ? (
        !theater && (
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
        )
      ) : (
        <ChatColumn channel={key} identity={identity ?? null} theater={theater} />
      )}
    </div>
  );
}

/** The channel's line under the video, styled like ChannelHeader. */
function Header({ login, channel }: { login: string; channel: TwitchChannel }) {
  const key = channelKey("twitch", login);
  const { identity, stream } = channel;
  const follows = useAllFollows();
  const following = follows.some((f) => followKeyOf(f) === key);
  const synced = following && isSyncedTwitchFollow(key);
  const drops = useQuery({
    queryKey: ["twitch-drops", "channel", login],
    queryFn: () => getTwitchChannelDrops(login),
    enabled: stream !== null,
    staleTime: 5 * 60_000,
  }).data;
  const campaign = stream ? drops?.find((c) => isActiveCampaign(c)) : undefined;
  const collecting = useTwitchWindow((s) => s.watching === login);
  const [failed, setFailed] = useState(false);
  const queryClient = useQueryClient();
  const collect = () => {
    setFailed(false);
    void watchOnTwitch(login)
      .then(() => queryClient.invalidateQueries({ queryKey: ["twitch-drops", "inventory"] }))
      .catch(() => setFailed(true));
  };
  return (
    <div className="flex shrink-0 items-center gap-4 px-1 motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]">
      <span className="relative shrink-0">
        <Avatar src={identity.avatarUrl} name={identity.name} size={stream ? 52 : 84} live={stream !== null} />
        <PlatformMark platform="twitch" size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className={cn("font-display leading-tight font-semibold tracking-[-0.02em]", stream ? "text-xl" : "text-3xl")}>
            {identity.name}
          </h1>
          {stream ? (
            <span className="inline-flex items-center gap-2.5">
              <LivePill />
              <Uptime startedAt={stream.startedAt} />
            </span>
          ) : (
            <span className="rounded-[4px] bg-raised px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-fog">
              {t("OFFLINE")}
            </span>
          )}
        </div>
        {stream?.title && (
          <p className="mt-1 w-fit max-w-full truncate text-[0.8125rem] text-mist" title={stream.title} data-selectable>
            {stream.title}
          </p>
        )}
        {(stream?.category || campaign) && (
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {!stream?.category ? null : stream.category.slug ? (
              <Link
                href={`/category/${stream.category.slug}`}
                className="rounded-md bg-raised px-2 py-0.5 text-2xs font-semibold text-mist transition-colors hover:text-paper"
              >
                {stream.category.name}
              </Link>
            ) : (
              <span className="rounded-md bg-raised px-2 py-0.5 text-2xs font-semibold text-mist">{stream.category.name}</span>
            )}
            {campaign && <DropsLink href="/drops/twitch" name={campaign.name} />}
            {failed && (
              <span className="text-2xs text-alert" role="alert">
                {t("Couldn't open Twitch.")}
              </span>
            )}
          </span>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          {campaign && (
            <button
              type="button"
              onClick={collect}
              title={t("Drops need Twitch's own player: opens this stream on twitch.tv, where you sign in")}
              className={cn(ACTION, collecting ? KEY_ON : KEY_GHOST, "px-3")}
            >
              <Gift className="size-4" />
              {collecting ? t("Open in the Twitch window") : t("Watch for drops")}
            </button>
          )}
          {synced ? (
            <span title={t("Followed on Twitch")} className={cn(ACTION, KEY_ON, "w-9 justify-center")}>
              <Heart className="size-4 fill-signal text-signal" />
            </span>
          ) : following ? (
            <button
              type="button"
              onClick={() => void unfollow(key)}
              aria-label={t("Unfollow")}
              title={t("Following · click to remove")}
              className={cn(ACTION, KEY_ON, "group/follow w-9 justify-center")}
            >
              <Heart className="size-4 fill-signal text-signal transition-colors group-hover/follow:hidden" />
              <HeartOff className="hidden size-4 text-alert group-hover/follow:block" />
            </button>
          ) : (
            <button type="button" onClick={() => void follow(identity)} className={cn(ACTION, KEY_PRIMARY, "px-3.5")}>
              <Heart className="size-4" />
              {t("Follow")}
            </button>
          )}
          <button
            type="button"
            aria-label={t("Open on Twitch")}
            title={t("Open on Twitch")}
            onClick={() => void openExternal(`https://www.twitch.tv/${login}`)}
            className={cn(ACTION, KEY_GHOST, "w-9 justify-center")}
          >
            <ExternalLink className="size-4" />
          </button>
        </div>
        {stream && (
          <span className="text-xs text-mist">
            <span className="font-semibold text-signal tabular">{formatViewers(stream.viewers)}</span> {t("watching")}
          </span>
        )}
      </div>
    </div>
  );
}

/** Resizable chat column, as on a Kick channel's page. */
function ChatColumn({ channel, identity, theater }: { channel: string; identity: ChannelIdentity | null; theater: boolean }) {
  const poppedOut = useChatPopout((s) => s.slug === channel);
  const plain = useSettings((s) => !s.chatBackground) && !theater;
  const { style, dragging, grip, below } = useChatResize({ theater });
  return (
    <div className="group/chat relative flex shrink-0" style={style}>
      {grip}
      <div
        className={cn(
          "min-w-0 flex-1 overflow-hidden transition-[box-shadow,border-color] duration-150",
          theater
            ? cn(below ? "border-t" : "border-l", "border-white/[0.05] peer-hover:border-signal-line")
            : !plain && "rounded-2xl ring-1 ring-white/[0.06] peer-hover:ring-signal-line",
          dragging && (theater ? "border-signal-line" : !plain && "ring-signal-line"),
        )}
      >
        {poppedOut ? (
          <ChatPoppedOut slug={channel} />
        ) : (
          <ChatPanel key={channel} slug={channel} identity={identity} plain={plain} topRight={!below} />
        )}
      </div>
    </div>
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
