import { useSyncExternalStore } from "react";
import { useTwitchChatExtras } from "./TwitchChatPanel";
import { useTwitchChatBuffer } from "./twitchChatBuffer";
import { parseChannelKey } from "@/lib/channelKey";
import { useLocation } from "wouter";
import { Clock } from "@/components/animate-ui/icons/clock";
import { PanelRightClose } from "@/components/animate-ui/icons/panel-right-close";
import { Settings } from "@/components/animate-ui/icons/settings";
import { SquareArrowOutUpRight } from "@/components/animate-ui/icons/square-arrow-out-up-right";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { useNow } from "@/components/useNow";
import { describeError } from "@/kick/errors";
import { cn } from "@/lib/cn";
import type { SubscriberBadge } from "@/kick/subscriberBadges";
import { useBoxTime } from "@/features/supporters/boxTime";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { LatencyBadge } from "@/features/player/LatencyBadge";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { useKickSlots } from "@/features/channel/useVodChat";
import { ReplayChat } from "@/features/channel/VodChat";
import { ChattersBadge } from "./ChattersBadge";
import { EmoteCatalogContext, useEmoteCatalog } from "@/features/emotes/useEmoteCatalog";
import { SevenTvStatus } from "@/features/emotes/SevenTvStatus";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import type { ChatBuffer } from "./chatBuffer";
import { ChatInput } from "./ChatInput";
import { openSettings, useUi } from "@/app/ui";
import { openModDashboardInMainWindow } from "@/app/openInApp";
import { WindowControls } from "@/app/WindowControls";
import { ChatQuickSettings } from "@/features/bigpicture/ChatQuickSettings";
import { ChatDetailDock } from "@/features/bigpicture/ChatDetailDock";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { GiftLeaderboard, PinnedMessageBanner } from "./ChatTopBars";
import { ModFeedbackStrip } from "./ModFeedbackStrip";
import { ModToolsMenu } from "./ModToolsMenu";
import { useModeration } from "./useModeration";
import { PollBanner } from "./PollBanner";
import { PredictionBanner } from "./PredictionBanner";
import { ChannelPointsBar } from "./ChannelPointsBar";
import { DailyRewardButton } from "@/features/bigpicture/DailyRewardButton";
import { ChatList } from "./ChatList";
import { usePublishLiveChat } from "./liveChat";
import { SubscriberBadgesContext } from "./RoleBadges";
import { useChat } from "./useChat";
import { useMutedUsersLoader } from "./mutedUsers";
import { useScheduler } from "./useScheduler";
import { useChannelStats } from "./useChannelStats";
import { closeChatPopout, openChatPopout } from "./chatPopout";
import { t } from "@/i18n";

const NO_BADGES: SubscriberBadge[] = [];

/**
 * `plain`: no background of its own, the messages sit on whatever is behind the chat (with a soft shadow to stay readable).
 * `popout`: this is the chat's own window, whose button puts the chat back into the main window.
 */
export function ChatPanel({
  slug,
  identity,
  plain = false,
  popout = false,
  buffer: sharedBuffer,
  onHide,
  topRight = true,
}: {
  slug: string;
  identity: ChannelIdentity | null;
  /** The chat's buffer when someone else holds its socket (the multistream); `null` while that is not ready. Left out, the panel opens its own. */
  buffer?: ChatBuffer | null;
  plain?: boolean;
  popout?: boolean;
  /** Puts this chat away; left out, it hides the channel page's chat (the `chatHidden` setting). */
  onHide?: () => void;
  /** Its header is in the window's corner, so in the theatre it carries the window's buttons; false for a chat under the video. */
  topRight?: boolean;
}) {
  useMutedUsersLoader();
  useBoxTime(true, "chat");
  const [location, navigate] = useLocation();
  const onDashboardPage = location.endsWith("/mod");
  const moderation = useModeration(slug);
  // Not on the dashboard itself; from a popped-out chat, open it in the main window.
  const openDashboard =
    onDashboardPage || !moderation.can
      ? undefined
      : popout
        ? () => void openModDashboardInMainWindow(slug)
        : () => navigate(`/c/${slug}/mod`);
  // A Twitch channel (`twitch:<login>`): its chat comes from Twitch, and the Kick-only bars and tools are left out.
  const { platform, slug: login } = parseChannelKey(slug);
  const twitch = platform === "twitch";
  const twitchBadges = useTwitchChatExtras(twitch ? login : "", twitch ? (identity?.userId ?? null) : null).badges;
  const twitchBuffer = useTwitchChatBuffer(twitch ? slug : "", twitchBadges);
  const own = useChat(slug, sharedBuffer === undefined && !twitch);
  const buffer = twitch ? twitchBuffer : sharedBuffer === undefined ? own.buffer : sharedBuffer;
  const lookupError = twitch ? null : own.lookupError;
  const kickSlots = useKickSlots(own.channelId ?? undefined);
  const { retryLookup } = own;
  const catalog = useEmoteCatalog(slug, identity?.userId ?? null, buffer);
  const stats = useChannelStats(buffer, catalog.words);
  usePublishLiveChat(slug, buffer, catalog, stats);
  const subscriberBadges = useWebChannel(slug).data?.subscriberBadges ?? NO_BADGES;
  // The live player of this channel went back in time: the chat follows the picture.
  const rewind = usePlaybackStats((s) => s.rewind);
  const rewound = rewind?.slug === slug ? rewind : null;
  const jumpToLive = usePlaybackStats((s) => s.jumpToLive);
  const playerClock = usePlaybackStats((s) => s.clock);
  const scheduledSent = useScheduler(slug);
  const bigPicture = useUi((s) => s.bigPicture);
  // Theatre hides the top bar, so the chat header becomes the window's handle (and carries its buttons, unless fullscreen).
  const inTheater = useUi((s) => s.theater);
  const immersive = useUi((s) => s.immersive);
  const theater = inTheater && !popout;
  const framelessControls = theater && !immersive && !bigPicture && topRight;
  // Hooks always run, in the same order: the setting is read whether or not Big Picture is on.
  const chatStyle = useSettings((s) => s.bigPictureChat);
  const detailDock = bigPicture && chatStyle === "detail";

  return (
    <EmoteCatalogContext.Provider value={catalog}>
      <SubscriberBadgesContext.Provider value={subscriberBadges}>
        <section data-chat-drop aria-label={t("Chat")} className={cn("flex h-full min-h-0 flex-col", !plain && "bg-panel")}>
          <header
            data-chat-head
            data-tauri-drag-region={theater || undefined}
            className="@container/chathead flex h-12 shrink-0 items-center justify-between gap-2 px-4"
          >
            {/* The title stays: as the chat narrows, 7TV goes first, then the latency. Beside the window's own buttons (theatre) that comes
                sooner, and there a very narrow chat gives up the title too, but never a button. */}
            <h2
              data-tauri-drag-region={theater || undefined}
              className={cn(
                "min-w-0 flex-1 truncate text-[0.8125rem] font-semibold tracking-[-0.01em] text-paper",
                framelessControls && "@max-[29rem]/chathead:hidden",
              )}
            >
              {t("Stream chat")}
            </h2>
            <div
              data-tauri-drag-region={theater || undefined}
              className={cn(
                "flex items-center justify-end gap-2",
                framelessControls ? "min-w-0 flex-1 overflow-hidden @min-[29rem]/chathead:flex-none" : "shrink-0",
              )}
            >
              {buffer && <ChatStatus buffer={buffer} />}
              <span className={cn("contents", framelessControls ? "@max-[37rem]/chathead:hidden" : "@max-[28rem]/chathead:hidden")}>
                <SevenTvStatus broadcasterUserId={identity?.userId ?? null} platform={platform} />
              </span>
              {!twitch && <ChattersBadge slug={slug} channelId={own.channelId} stats={stats} />}
              <span className={cn("contents", framelessControls ? "@max-[33rem]/chathead:hidden" : "@max-[25rem]/chathead:hidden")}>
                {/* Twitch's buffer swings a whole segment at a time, so the number jumps around and means little there. */}
                {!twitch && <LatencyBadge />}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!twitch && <ModToolsMenu slug={slug} onDashboard={openDashboard} />}
              {!popout && !bigPicture && (
                <button
                  type="button"
                  onClick={onHide ?? (() => updateSettings({ chatHidden: true }))}
                  aria-label={t("Hide chat")}
                  title={t("Hide chat")}
                  className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
                >
                  <PanelRightClose animateOnHover animateOnTap className="size-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => (popout ? closeChatPopout() : openChatPopout(slug))}
                aria-label={popout ? t("Put chat back") : t("Pop out chat")}
                title={popout ? t("Put chat back into the main window") : t("Pop out chat into its own window")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                {popout ? (
                  <PanelRightClose animateOnHover animateOnTap className="size-4" />
                ) : (
                  <SquareArrowOutUpRight animateOnHover animateOnTap className="size-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => openSettings("chat")}
                aria-label={t("Chat settings")}
                title={t("Chat settings")}
                className="-mr-1.5 rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <Settings animateOnHover animateOnTap className="size-4" />
              </button>
              {framelessControls && (
                <div className="-mr-1 h-12 self-stretch">
                  <WindowControls />
                </div>
              )}
            </div>
          </header>
          {lookupError ? (
            <div className="flex-1 p-3">
              <Notice
                tone="error"
                title={t("Chat couldn't load")}
                action={
                  <Button size="sm" onClick={() => void retryLookup()}>
                    {t("Try again")}
                  </Button>
                }
              >
                {describeError(lookupError)}
              </Notice>
            </div>
          ) : buffer ? (
            <>
              <div data-chat-bar>{!twitch && <GiftLeaderboard slug={slug} channelId={own.channelId ?? undefined} />}</div>
              {/* relative: anchors the pinned message's tab while it's slid away. */}
              <div
                data-chat-plain={plain ? "" : undefined}
                className={cn("relative flex min-h-0 flex-1 flex-col", plain && "[text-shadow:0_1px_6px_rgb(0_0_0/0.65)]")}
              >
                {rewound && (
                  <>
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-seam px-4 py-2 text-xs text-mist">
                      <span>{t("Chat as it was at this moment of the stream")}</span>
                      {jumpToLive && (
                        <button
                          type="button"
                          onClick={jumpToLive}
                          className="shrink-0 rounded-md px-2 py-1 font-semibold text-signal hover:bg-hover"
                        >
                          {t("Back to live")}
                        </button>
                      )}
                    </div>
                    <ReplayChat
                      slug={slug}
                      load={kickSlots}
                      wallAt={rewound.at}
                      clock={playerClock}
                      empty={t("Chat from this moment of the stream appears here.")}
                    />
                  </>
                )}
                {/* Live chat stays mounted while rewound, so its scroll and pause state are as left when coming back. */}
                <div className={rewound ? "hidden" : "contents"}>
                  {!twitch && <PollBanner buffer={buffer} slug={slug} />}
                  <PredictionBanner buffer={buffer} />
                  <PinnedMessageBanner buffer={buffer} slug={slug} />
                  <ChatList slug={slug} buffer={buffer} />
                </div>
              </div>
            </>
          ) : (
            <p className="flex-1 px-3 py-2 text-xs text-fog">{t("Connecting to chat…")}</p>
          )}
          {scheduledSent && (
            <p
              role="status"
              className="mx-3 mb-1 flex items-center gap-1.5 truncate rounded-lg bg-signal-soft px-2.5 py-1.5 text-2xs text-signal motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
            >
              <Clock animateOnHover animateOnTap className="size-3 shrink-0" />
              <span className="truncate">
                {t("Scheduled message sent:")} {scheduledSent.text}
              </span>
            </p>
          )}
          <ModFeedbackStrip />
          {detailDock && <ChatDetailDock />}
          <ChatInput slug={slug} identity={identity} chatters={() => buffer?.getSnapshot().messages.map((m) => m.sender.username) ?? []} />
          {bigPicture ? (
            // Big Picture: the chat's settings sit under the box, in place of the small gear that left the header.
            <div data-bp-chat-footer className="flex items-center gap-3 px-4 pb-4">
              <div className="min-w-0 flex-1 empty:hidden">{!twitch && <ChannelPointsBar slug={slug} onDashboard={openDashboard} />}</div>
              <div className="ml-auto flex shrink-0 items-center gap-3">
                <DailyRewardButton />
                <ChatQuickSettings />
              </div>
            </div>
          ) : (
            !twitch && (
              <div className="-mt-2 px-3 pb-2 empty:hidden">
                <ChannelPointsBar slug={slug} onDashboard={openDashboard} />
              </div>
            )
          )}
        </section>
      </SubscriberBadgesContext.Provider>
    </EmoteCatalogContext.Provider>
  );
}

function ChatStatus({ buffer }: { buffer: ChatBuffer }) {
  const status = useSyncExternalStore(buffer.subscribe, () => buffer.getSnapshot().status);
  const retryAt = useSyncExternalStore(buffer.subscribe, () => buffer.getSnapshot().retryAt);
  if (status === "connected") return null;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-2xs", status === "error" || status === "offline" ? "text-amber" : "text-fog")}
      role="status"
    >
      <span className="size-1.5 rounded-full bg-current" />
      {status === "connecting" && t("Connecting")}
      {status === "reconnecting" && <Reconnecting retryAt={retryAt} />}
      {status === "offline" && t("Offline — waiting for network")}
      {status === "error" && t("Chat unavailable")}
    </span>
  );
}

function Reconnecting({ retryAt }: { retryAt: number | null }) {
  const now = useNow();
  const seconds = retryAt ? Math.ceil((retryAt - now) / 1000) : 0;
  return <span className="tabular">{seconds > 0 ? t("Reconnecting in {seconds}s", { seconds: seconds }) : t("Reconnecting")}</span>;
}
