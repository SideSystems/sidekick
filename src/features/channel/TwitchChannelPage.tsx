import { openExternal } from "@/lib/open";
import { useRef, useState } from "react";
import { Link } from "wouter";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { AmbientGlow } from "@/features/player/AmbientGlow";
import { PlayerSlot, TheaterWindowControls } from "./ChannelPage";
import { useEffect } from "react";
import { ExternalLink, Gift, Heart, HeartOff, PanelRightOpen } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { ErrorScene } from "@/components/ErrorScene";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { PlatformMark } from "@/components/PlatformMark";
import { Popover, barButtonClass } from "@/components/Popover";
import { Skeleton } from "@/components/Skeleton";
import { Switch } from "@/components/Switch";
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
import { confirmWarning, useConfirmedWarnings, useDropCollecting, warningKey } from "@/platforms/twitch/web";
import { SupporterBadge } from "@/features/supporters/SupporterBadge";
import { useTwitchChannelDrops } from "@/features/rewards/TwitchDropCollector";
import { platform } from "@/lib/platform";
import { isActiveCampaign } from "@/kick/unofficial/drops";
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
  const warnings = channel.data?.stream?.contentWarnings;
  const confirmed = useConfirmedWarnings((s) => warnings !== undefined && s[name] === warningKey(warnings));
  // Asked only before the stream starts: one that plays already (the mini player, another panel) is not taken away.
  const [started, setStarted] = useState(() => {
    const { slug, kept } = usePlayerDock.getState();
    return slug === key || kept.includes(key);
  });
  if (!started && !offline && channel.data && (!warnings || confirmed)) setStarted(true);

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
                    {started ? (
                      <PlayerSlot slug={key} />
                    ) : (
                      <div className="flex size-full items-center justify-center">
                        {warnings && identity ? (
                          <ContentWarning identity={identity} labels={warnings} />
                        ) : (
                          channel.isError && (
                            <div className="flex items-center gap-3 text-[0.8125rem] text-mist">
                              {t("Can't reach Twitch.")}
                              <Button size="sm" disabled={channel.isFetching} onClick={() => void channel.refetch()}>
                                {t("Try again")}
                              </Button>
                            </div>
                          )
                        )}
                      </div>
                    )}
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

/** Twitch's content warning, in place of the stream until the user confirms it. */
function ContentWarning({ identity, labels }: { identity: ChannelIdentity; labels: string[] }) {
  const collects = useSettings((s) => s.twitchDrops) && platform !== "linux";
  return (
    <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Avatar src={identity.avatarUrl} name={identity.name} size={64} />
      <h2 className="text-lg font-semibold text-paper">{t("{name} streams for certain audiences only", { name: identity.name })}</h2>
      <p className="text-sm text-mist">{t("May contain: {labels}", { labels: labels.join(", ") })}</p>
      <Button variant="primary" className="mt-2" onClick={() => confirmWarning(identity.slug, labels)}>
        {t("Start watching")}
      </Button>
      {collects && <p className="text-2xs text-fog">{t("This confirms Twitch's warning too, so drops count.")}</p>}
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
  const drops = useTwitchChannelDrops(stream ? login : null);
  const campaign = stream ? drops?.find((c) => isActiveCampaign(c)) : undefined;
  const collects = useSettings((s) => s.twitchDrops) && platform !== "linux";
  const collecting = useDropCollecting((s) => s.login === login);
  const signedOut = useDropCollecting((s) => s.signedOut);
  const warning = useDropCollecting((s) => (s.warning?.login === login ? s.warning : null));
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
          <SupporterBadge platform="twitch" id={null} login={login} />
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
            {campaign && platform !== "linux" && (
              <label
                title={t(
                  "While you watch a stream with drops, a hidden Twitch page plays it too in the lowest quality, so Twitch counts the time",
                )}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-raised py-0.5 pr-1 pl-2 text-2xs font-semibold transition-colors hover:text-paper",
                  collects ? "text-paper" : "text-mist",
                )}
              >
                {t("Collect drops")}
                <Switch small checked={collects} onChange={(twitchDrops) => updateSettings({ twitchDrops })} />
              </label>
            )}
            {campaign && collects && collecting && <span className="text-2xs text-fog">{t("Collecting while you watch")}</span>}
            {campaign && collects && signedOut && (
              <Link href="/drops/twitch" className="text-2xs font-semibold text-mist underline hover:text-paper">
                {t("Sign in to collect drops")}
              </Link>
            )}
            {campaign && collects && warning && (
              <Popover
                fixed
                label={t("Confirm Twitch's warning to collect drops")}
                className="w-80 p-4"
                trigger={() => (
                  <span className="text-2xs font-semibold text-mist underline hover:text-paper">
                    {t("Confirm Twitch's warning to collect drops")}
                  </span>
                )}
              >
                {(close) => (
                  <div className="flex flex-col gap-2 text-[0.8125rem] text-mist">
                    {warning.text.map((line, i) => (
                      <p key={line} className={cn(i === 0 && "text-sm font-semibold text-paper")}>
                        {line}
                      </p>
                    ))}
                    <span className="mt-2 flex gap-2">
                      <Button variant="primary" size="sm" onClick={() => confirmWarning(login, stream?.contentWarnings ?? [])}>
                        {t("Confirm and collect")}
                      </Button>
                      <Button size="sm" onClick={close}>
                        {t("Not now")}
                      </Button>
                    </span>
                  </div>
                )}
              </Popover>
            )}
          </span>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          {campaign && platform === "linux" && (
            <button
              type="button"
              onClick={() => void openExternal(`https://www.twitch.tv/${login}`)}
              title={t("Drops need Twitch's own player: opens this stream on twitch.tv")}
              className={cn(ACTION, KEY_GHOST, "px-3")}
            >
              <Gift className="size-4" />
              {t("Watch for drops")}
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
