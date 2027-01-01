import { useEffect, useMemo, useRef, useState } from "react";
import { Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { LayoutDashboard, Pin, Plus, SlidersHorizontal, X } from "lucide-react";
import { openModDashboardInMainWindow } from "@/app/openInApp";
import { cn } from "@/lib/cn";
import { useSession } from "@/features/auth/session";
import { useOwnSlug } from "@/features/channel/useOwnSlug";
import { useChannel } from "@/features/channel/useChannel";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { EmoteHighQualityContext } from "@/features/emotes/EmoteImage";
import { EmoteCatalogContext, useEmoteCatalog } from "@/features/emotes/useEmoteCatalog";
import { SongBar } from "@/features/chat/SongBar";
import { ChatInput } from "@/features/chat/ChatInput";
import { ChannelPointsBar } from "@/features/chat/ChannelPointsBar";
import { ChatLinkPrefsContext } from "@/features/chat/chatLinkPrefs";
import { ClockFormatContext } from "@/features/chat/clockFormat";
import { ChatList } from "@/features/chat/ChatList";
import { PinnedMessageBanner } from "@/features/chat/ChatTopBars";
import { PollBanner } from "@/features/chat/PollBanner";
import { PredictionBanner } from "@/features/chat/PredictionBanner";
import { usePointsPanel } from "@/features/chat/pointsPanel";
import type { ChatBuffer } from "@/features/chat/chatBuffer";
import { useLiveChat } from "@/features/chat/liveChat";
import { ModFeedbackStrip } from "@/features/chat/ModFeedbackStrip";
import { ModToolsMenu } from "@/features/chat/ModToolsMenu";
import { useModeration } from "@/features/chat/useModeration";
import { ModPrefsContext } from "@/features/chat/modPrefs";
import { useMutedUsersLoader } from "@/features/chat/mutedUsers";
import { SubscriberBadgesContext } from "@/features/chat/RoleBadges";
import { useChannelStats } from "@/features/chat/useChannelStats";
import { useChat } from "@/features/chat/useChat";
import { SettingsDialog } from "@/features/settings/SettingsDialog";
import { updateSettings, useSettings } from "@/features/settings/settings";
import type { SubscriberBadge } from "@/kick/subscriberBadges";
import { SideChatAdd } from "./SideChatAdd";
import { SideChatSettings } from "./SideChatSettings";
import { SideChatStats } from "./SideChatStats";
import { openMainWindow, setSideChatOnTop } from "./sidechat";
import { rem, viewOf } from "./sideChatView";
import { removeTab, setUnread, tabsOf, useSideChatUnread } from "./sideChatTabs";
import { usePartnersSync } from "@/features/partners/partners";
import { useSideKickBadgesSync } from "@/features/badges/sidekickBadges";
import { useBoxTime } from "@/features/supporters/boxTime";
import { useSupportersSync } from "@/features/supporters/supporters";
import { t } from "@/i18n";
import badgeMark from "../../../assets/logo-badge.svg";

const NO_BADGES: SubscriberBadge[] = [];

/**
 * The whole of the SideChat window. The first tab is the signed-in user's own channel, and its slug comes from the sign-in, never from the
 * window's address. Other channels can be added as tabs after it.
 */
export function SideChatWindow() {
  usePartnersSync();
  useSideKickBadgesSync();
  useSupportersSync();
  const user = useSession((s) => s.user);
  if (!user) {
    return (
      <div className="flex h-full items-center justify-center bg-ink px-6 text-center">
        <p className="text-[0.8125rem] text-fog">{t("Sign in to SideKick to use SideChat.")}</p>
      </div>
    );
  }
  return (
    <Router hook={useHashLocation}>
      <ClockScope>
        <QualityScope>
          <OwnSideChat name={user.name} />
        </QualityScope>
      </ClockScope>
      <SettingsDialog />
    </Router>
  );
}

/** Waits for the user's real slug, so the chat never connects to a guessed one. */
function OwnSideChat({ name }: { name: string }) {
  useBoxTime(true, "chat");
  const { slug, pending } = useOwnSlug(name);
  return pending ? null : <SideChat own={slug} />;
}

/** Every time in the window reads the way the streamer picked: 24-hour or 12-hour, with or without seconds. */
function ClockScope({ children }: { children: React.ReactNode }) {
  const hour24 = useSettings((s) => s.sideChatTime24h);
  const seconds = useSettings((s) => s.sideChatTimeSeconds);
  const format = useMemo(() => ({ hour24, seconds }), [hour24, seconds]);
  return <ClockFormatContext.Provider value={format}>{children}</ClockFormatContext.Provider>;
}

/** Emotes in the window load in the quality picked for SideChat. */
function QualityScope({ children }: { children: React.ReactNode }) {
  const high = useSettings((s) => s.sideChatEmoteHighQuality);
  return <EmoteHighQualityContext.Provider value={high}>{children}</EmoteHighQualityContext.Provider>;
}

function SideChat({ own }: { own: string }) {
  const layout = useSettings((s) => s.sideChatLayout);
  const gap = useSettings((s) => s.sideChatGap);
  const emote = useSettings((s) => s.sideChatEmotePx);
  const badgePx = useSettings((s) => s.sideChatBadgePx);
  const timePx = useSettings((s) => s.sideChatTimePx);
  const leading = useSettings((s) => s.sideChatLineHeight);
  const nameBold = useSettings((s) => s.sideChatNameBold);
  const onTop = useSettings((s) => s.sideChatOnTop);
  const extra = useSettings((s) => s.sideChatTabs);
  const tabs = tabsOf(own, extra);
  const [chosen, setChosen] = useState(own);
  const active = tabs.includes(chosen) ? chosen : own;
  const moderation = useModeration(active);
  const canOpenDashboard = active === own || moderation.can;
  const [panel, setPanel] = useState<"settings" | "add" | null>(null);
  /** The section of the settings panel to scroll to; the gear opens it from the top. */
  const [focus, setFocus] = useState<"moderation" | undefined>(undefined);
  const gearRef = useRef<HTMLButtonElement>(null);
  // The window opens above the others when it was left that way.
  useEffect(() => {
    if (onTop) setSideChatOnTop(true);
    // Once, when the window opens.
  }, []);
  const addRef = useRef<HTMLButtonElement>(null);

  return (
    <main
      data-sidechat={layout}
      style={
        {
          "--sc-gap": `${gap}px`,
          "--emote-h": rem(emote),
          "--sc-badge": rem(badgePx),
          "--sc-time": rem(timePx),
          "--sc-leading": leading,
          "--sc-name-weight": nameBold ? 800 : 600,
        } as React.CSSProperties
      }
      className="relative flex h-full min-h-0 flex-col bg-ink text-paper"
    >
      <header className="flex h-11 shrink-0 items-end gap-1 border-b border-seam pr-2 pl-1">
        <div role="tablist" aria-label={t("Channels")} className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
          {tabs.map((slug) => (
            <Tab
              key={slug}
              slug={slug}
              selected={slug === active}
              closable={slug !== own}
              onSelect={() => setChosen(slug)}
              onClose={() => removeTab(slug)}
            />
          ))}
          <button
            ref={addRef}
            type="button"
            aria-label={t("Open another channel's chat")}
            title={t("Open another channel's chat")}
            aria-expanded={panel === "add"}
            onClick={() => setPanel((p) => (p === "add" ? null : "add"))}
            className="flex h-9 w-9 shrink-0 items-center justify-center text-fog hover:text-paper aria-expanded:text-signal"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <div className="flex h-9 shrink-0 items-center gap-0.5">
          {/* Polls, predictions, clearing the chat and bans: shown only where the viewer is a moderator or the broadcaster. */}
          <ModToolsMenu
            key={active}
            slug={active}
            onDashboard={() => void openModDashboardInMainWindow(active)}
            onSettings={() => {
              setPanel("settings");
              setFocus("moderation");
            }}
          />
          {canOpenDashboard && (
            <HeaderButton label={t("Open the moderator dashboard")} onClick={() => void openModDashboardInMainWindow(active)}>
              <LayoutDashboard className="size-4" />
            </HeaderButton>
          )}
          <HeaderButton label={t("Open SideKick")} onClick={openMainWindow}>
            <img src={badgeMark} alt="" draggable={false} className="size-[18px]" />
          </HeaderButton>
          <HeaderButton
            label={onTop ? t("Stop keeping the window on top") : t("Keep the window on top")}
            pressed={onTop}
            onClick={() => {
              updateSettings({ sideChatOnTop: !onTop });
              setSideChatOnTop(!onTop);
            }}
          >
            <Pin className="size-4" />
          </HeaderButton>
          <HeaderButton
            ref={gearRef}
            label={t("Display settings")}
            expanded={panel === "settings"}
            onClick={() => {
              setFocus(undefined);
              setPanel((p) => (p === "settings" ? null : "settings"));
            }}
          >
            <SlidersHorizontal className="size-4" />
          </HeaderButton>
        </div>
      </header>
      {tabs.map((slug) => (
        <Pane key={slug} slug={slug} active={slug === active} />
      ))}
      <SongBar />
      {panel === "settings" && <SideChatSettings anchor={gearRef} focus={focus} onClose={() => setPanel(null)} />}
      {panel === "add" && (
        <SideChatAdd
          taken={tabs}
          anchor={addRef}
          onAdded={(slug) => {
            setChosen(slug);
            setPanel(null);
          }}
          onClose={() => setPanel(null)}
        />
      )}
    </main>
  );
}

/**
 * One channel's chat. Every tab stays mounted, so its connection and what was said keep going while another tab is shown; only the
 * shown one takes part in the app-wide "live chat" that the message box and the emote picker read.
 */
function Pane({ slug, active }: { slug: string; active: boolean }) {
  useMutedUsersLoader();
  const { identity } = useChannel(slug);
  const { buffer, lookupError, retryLookup } = useChat(slug);
  const catalog = useEmoteCatalog(slug, identity?.userId ?? null, buffer);
  const stats = useChannelStats(buffer, catalog.words);
  const subscriberBadges = useWebChannel(slug).data?.subscriberBadges ?? NO_BADGES;

  useEffect(() => {
    if (!active) return;
    useLiveChat.setState({ slug, buffer, catalog, stats });
    return () => {
      if (useLiveChat.getState().slug === slug) useLiveChat.setState({ slug: null, buffer: null, catalog: null, stats: null });
    };
  }, [active, slug, buffer, catalog, stats]);

  const timestamps = useSettings((s) => s.sideChatTimestamps);
  const badges = useSettings((s) => s.sideChatBadges);
  const mentions = useSettings((s) => s.sideChatMentions);
  const notices = useSettings((s) => s.sideChatNotices);
  const rewards = useSettings((s) => s.sideChatRewards);
  const kicks = useSettings((s) => s.sideChatKicks);
  const pointsBar = useSettings((s) => s.sideChatPointsBar);
  const pointsPanelOpen = usePointsPanel((s) => s.open);
  const quickBar = useSettings((s) => s.sideChatQuickBar);
  const images = useSettings((s) => s.sideChatImages);
  const linkTitles = useSettings((s) => s.sideChatLinkTitles);
  const linkPrefs = useMemo(() => ({ images, linkTitles }), [images, linkTitles]);
  const pinned = useSettings((s) => s.sideChatPinned);
  const polls = useSettings((s) => s.sideChatPolls);
  const statsBar = useSettings((s) => s.sideChatStats);
  const hideBots = useSettings((s) => s.sideChatHideBots);
  const sounds = useSettings((s) => s.sideChatSounds);
  const combos = useSettings((s) => s.sideChatCombos);
  const flyingEmotes = useSettings((s) => s.sideChatFlyingEmotes);
  const textPx = useSettings((s) => s.sideChatTextPx);
  const modQuickActions = useSettings((s) => s.sideChatModQuickActions);
  const modActionsPlace = useSettings((s) => s.sideChatModActionsPlace);
  const modShortcuts = useSettings((s) => s.sideChatModShortcuts);
  const quickTimeoutMinutes = useSettings((s) => s.sideChatQuickTimeoutMinutes);
  const hiddenActions = useSettings((s) => s.sideChatModActionsHidden);
  const modPrefs = useMemo(
    () => ({ quickActions: modQuickActions, actionsPlace: modActionsPlace, shortcuts: modShortcuts, quickTimeoutMinutes, hiddenActions }),
    [modQuickActions, modActionsPlace, modShortcuts, quickTimeoutMinutes, hiddenActions],
  );
  const view = useMemo(
    () =>
      viewOf({
        sideChatTextPx: textPx,
        sideChatTimestamps: timestamps,
        sideChatBadges: badges,
        sideChatMentions: mentions,
        sideChatNotices: notices,
        sideChatRewards: rewards,
        sideChatKicks: kicks,
        sideChatHideBots: hideBots,
        sideChatSounds: sounds,
        sideChatCombos: combos,
        sideChatFlyingEmotes: flyingEmotes,
      }),
    [textPx, timestamps, badges, mentions, notices, rewards, kicks, hideBots, sounds, combos, flyingEmotes],
  );

  useUnread(slug, buffer, active);

  return (
    <EmoteCatalogContext.Provider value={catalog}>
      <SubscriberBadgesContext.Provider value={subscriberBadges}>
        <ChatLinkPrefsContext.Provider value={linkPrefs}>
          <ModPrefsContext.Provider value={modPrefs}>
            <section
              data-chat-drop
              aria-label={t("{slug} chat", { slug: slug })}
              hidden={!active}
              className={cn("min-h-0 flex-1 flex-col", active ? "flex" : "hidden")}
            >
              {statsBar && <SideChatStats slug={slug} buffer={buffer} />}
              {lookupError ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                  <p className="text-[0.8125rem] text-fog">{t("Chat couldn't load.")}</p>
                  <button
                    type="button"
                    onClick={() => void retryLookup()}
                    className="h-8 rounded-lg bg-raised px-3 text-[0.8125rem] font-medium text-paper hover:bg-hover"
                  >
                    {t("Try again")}
                  </button>
                </div>
              ) : buffer ? (
                // relative: the pinned message's tab hangs off this box while it is slid away.
                <div className="relative flex min-h-0 flex-1 flex-col">
                  {polls && <PollBanner buffer={buffer} slug={slug} />}
                  {polls && <PredictionBanner buffer={buffer} />}
                  {pinned && <PinnedMessageBanner buffer={buffer} slug={slug} />}
                  <ChatList slug={slug} buffer={buffer} view={view} />
                </div>
              ) : (
                <p className="flex-1 px-3.5 py-3 text-xs text-fog">{t("Connecting to chat…")}</p>
              )}
              {active && <ModFeedbackStrip />}
              {/* One message box, in the tab shown: they all answer the same shortcuts and emote clicks. */}
              {active && (
                <ChatInput
                  slug={slug}
                  identity={identity}
                  chatters={() => buffer?.getSnapshot().messages.map((m) => m.sender.username) ?? []}
                  quickBar={quickBar}
                />
              )}
              {/* Your channel points, the rewards they buy and Kicks, like under the normal chat's box; their panel is shared, so one tab shows it. */}
              {/* Also while its panel is open with the bar switched off: settling a running prediction opens that panel. */}
              {active && (pointsBar || pointsPanelOpen) && (
                <div className="-mt-2 px-3 pb-2 empty:hidden">
                  <ChannelPointsBar slug={slug} />
                </div>
              )}
            </section>
          </ModPrefsContext.Provider>
        </ChatLinkPrefsContext.Provider>
      </SubscriberBadgesContext.Provider>
    </EmoteCatalogContext.Provider>
  );
}

/** Counts what came in while this tab was not shown, for the number on its tab, without re-rendering Pane on every chat flush. */
function useUnread(slug: string, buffer: ChatBuffer | null, active: boolean): void {
  const seen = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (!buffer) {
      setUnread(slug, 0);
      return;
    }
    const sync = () => {
      const received = buffer.getSnapshot().received;
      if (activeRef.current) {
        seen.current = received;
        setUnread(slug, 0);
      } else {
        setUnread(slug, Math.max(0, received - seen.current));
      }
    };
    sync();
    return buffer.subscribe(sync);
  }, [slug, buffer]);
  useEffect(() => {
    if (!active || !buffer) return;
    seen.current = buffer.getSnapshot().received;
    setUnread(slug, 0);
  }, [slug, buffer, active]);
}

function Tab({
  slug,
  selected,
  closable,
  onSelect,
  onClose,
}: {
  slug: string;
  selected: boolean;
  closable: boolean;
  onSelect(): void;
  onClose(): void;
}) {
  const { channel, identity } = useChannel(slug);
  const live = channel.data?.live ?? null;
  const unread = useSideChatUnread((s) => s.counts[slug] ?? 0);
  return (
    <div className={cn("group/tab flex h-9 shrink-0 items-center border-b-2", selected ? "border-signal" : "border-transparent")}>
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          "flex h-full items-center gap-1.5 pr-1.5 pl-3 text-[0.8125rem] font-medium",
          selected ? "text-paper" : "text-fog hover:text-paper",
          !closable && "pr-3",
        )}
      >
        <span className={cn("size-1.5 rounded-full", live ? "bg-signal" : "bg-fog")} aria-hidden />
        {identity?.name ?? slug}
        {unread > 0 && <span className="font-mono text-2xs text-amber tabular">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {closable && (
        <button
          type="button"
          aria-label={t("Close {slug}", { slug: slug })}
          title={t("Close {slug}", { slug: slug })}
          onClick={onClose}
          className="mr-1 flex size-5 items-center justify-center rounded text-fog hover:bg-raised hover:text-paper"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

function HeaderButton({
  label,
  pressed,
  expanded,
  onClick,
  children,
  ref,
}: {
  label: string;
  pressed?: boolean;
  expanded?: boolean;
  onClick(): void;
  children: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  const on = pressed === true || expanded === true;
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={onClick}
      className={cn(
        "flex size-7 items-center justify-center rounded-md transition-colors",
        on ? "text-signal" : "text-fog hover:text-paper",
        expanded ? "bg-raised" : "hover:bg-raised",
      )}
    >
      {children}
    </button>
  );
}
