import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { setNowPlayingDemo, useNowPlayingDemo } from "@/features/integrations/nowPlayingDemo";
import { openBigPicture } from "@/features/bigpicture/bigPicture";
import { BigPictureShortcuts } from "@/features/bigpicture/BigPictureHelp";
import { BigPictureSettings } from "@/features/bigpicture/BigPictureSettings";
import {
  BadgeCheck,
  EyeOff,
  FlaskConical,
  Gamepad2,
  Gift,
  History,
  Heart,
  Info,
  Keyboard,
  KeyRound,
  Lightbulb,
  Music,
  MonitorPlay,
  ScrollText,
  Settings2,
  TriangleAlert,
  Wrench,
  Moon,
} from "lucide-react";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";
import { Download } from "@/components/animate-ui/icons/download";
import { MessageSquareText } from "@/components/animate-ui/icons/message-square-text";
import { RotateCcw } from "@/components/animate-ui/icons/rotate-ccw";
import { Search } from "@/components/animate-ui/icons/search";
import { Star } from "@/components/animate-ui/icons/star";
import { UserRound } from "@/components/animate-ui/icons/user-round";
import { X } from "@/components/animate-ui/icons/x";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { closeSettings, openSettings, useSettingsDialog, useUi } from "@/app/ui";
import { TEXT_SCALES, UI_SCALES } from "@/app/appearance";
import { AppCredentialsForm } from "@/features/auth/AppCredentialsForm";
import { CopyField } from "@/features/auth/CopyField";
import { DetailedLogSetting } from "@/features/diagnostics/DetailedLogSetting";
import { DiagnosticsActions } from "@/features/diagnostics/DiagnosticsActions";
import { cancelSignIn, clearAppCredentials, signIn, signOut, useSession } from "@/features/auth/session";
import { useFinishSigningInHint, useKickSessionPossible, noFollowsOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { CHAT_TABS, LIST_TABS, ResetChatSection, ShortcutsTab } from "@/features/chat/chatSettingsTabs";
import { describeError } from "@/kick/errors";
import { resetMiniPlayerLayout } from "@/features/player/miniPlayer";
import { FavoritesSettings } from "@/features/library/FavoritesSettings";
import { HiddenChannelsSettings } from "@/features/library/HiddenChannelsSettings";
import { AudioEnhancerSetting } from "@/features/player/AudioEnhancerSetting";
import { GpuAccelerationSetting } from "@/features/player/GpuAccelerationSetting";
import { MediaKeysSetting } from "@/features/player/MediaKeysSetting";
import { VideoDecodeSetting } from "@/features/player/VideoDecodeSetting";
import { VideoEngineSetting } from "@/features/player/VideoEngineSetting";
import { openOnboarding } from "@/features/onboarding/onboarding";
import { UpdatePreviews, UpdatesSection } from "@/features/updates/UpdatesSection";
import { NightlySection } from "@/features/updates/NightlySection";
import { TipsSection } from "@/features/updates/TipsSection";
import { VersionHistory } from "@/features/updates/VersionHistory";
import { AboutHero } from "./AboutHero";
import { ErrorPagesSection } from "./ErrorPagesSection";
import { TestEventsSections } from "./TestEventsPage";
import { LANGUAGES } from "@/i18n";
import { canFollowStream } from "@/features/player/streamFlow";
import { HotkeySettings } from "./HotkeySettings";
import { LatencyReserveSetting } from "./LatencyReserveSetting";
import { updateSettings, useSettings } from "./settings";
import { ChoiceSetting, PercentSetting, Section, Toggle } from "./controls";
import { ThemePicker } from "./ThemePicker";
import type { SettingsPage, SettingsTab } from "./settingsTab";
import { t } from "@/i18n";
import { osName, platform, secretStoreName } from "@/lib/platform";
import { ambientSupported } from "@/features/player/AmbientGlow";
import { PartnerSettings } from "@/features/partners/PartnerSettings";
import { PendingDot } from "@/features/partners/PendingDot";
import { BoxDot } from "@/features/supporters/BoxDot";
import { Thanks } from "@/features/supporters/Thanks";
import { SupportSettings } from "@/features/supporters/SupportSettings";

/** A block that is a single card: the card's own title is its heading, so the block draws none. */
const card = (id: string, label: string, icon: SettingsTab["icon"], render: () => ReactNode): SettingsTab => ({
  id,
  get label() {
    return t(label);
  },
  icon,
  description: "",
  bare: true,
  render,
});

const APP_TABS: SettingsTab[] = [
  card("kick-account", "Kick account", UserRound, () => <AccountSection />),
  card("appearance", "Appearance", Settings2, () => (
    <Section title={t("Appearance")}>
      <ChoiceSetting setting="language" label={t("Language")} options={LANGUAGES.map(({ value, label }) => ({ value, label }))} />
      <ScaleSetting
        setting="uiScale"
        label={t("UI scale")}
        hint={t("Everything, like browser zoom · Ctrl + / Ctrl − / Ctrl 0")}
        values={UI_SCALES}
      />
      <ScaleSetting setting="textScale" label={t("Text size")} hint={t("Only the text, on top of the UI scale")} values={TEXT_SCALES} />
      <ThemeSettings />
    </Section>
  )),
  card("window", "Window", Settings2, () => (
    <Section title={t("Window")}>
      <ChoiceSetting
        setting="closeAction"
        label={t("When the window is closed")}
        hint={t("Hidden in the tray, nothing plays or draws, and go-live alerts still arrive. Ask shows the question each time.")}
        options={[
          { value: "ask", label: "Ask me" },
          { value: "tray", label: t("Hide to tray") },
          { value: "quit", label: "Quit" },
        ]}
      />
    </Section>
  )),
  card("big-picture", "Big Picture", Gamepad2, () => (
    <Section title={t("Big Picture")}>
      <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
        <span className="flex min-w-0 flex-col gap-0.5">
          {t("Keyboard-driven layout for the couch")}
          <span className="text-2xs leading-snug text-fog">
            {t("Big tiles, arrow keys to move, Enter to open. The regular layout stays as it is. Ctrl+Shift+B switches it on and off.")}
          </span>
        </span>
        <Button
          variant="primary"
          onClick={() => {
            closeSettings();
            openBigPicture();
          }}
        >
          {t("Open Big Picture")}
        </Button>
      </div>
      <Toggle setting="bigPictureAtStart" label={t("Start the app in Big Picture")} />
      <Toggle
        setting="bigPictureAsk"
        label={t("Ask how to open it")}
        hint={t("A question each time: in the window or fullscreen. Off opens it the way set below.")}
      />
      <Toggle
        setting="bigPictureFullscreen"
        label={t("Fill the whole screen")}
        hint={t("Big Picture takes the window fullscreen. Off keeps it in its window, with the same look.")}
      />
    </Section>
  )),
  card("big-picture-sound", "Previews", Gamepad2, () => (
    <Section title={t("Previews")}>
      <Toggle
        setting="bigPicturePreviewSound"
        label={t("Sound in previews")}
        hint={t(
          "The big stream on Home plays with sound by itself, and tiles play with sound while you rest on them. Off keeps them all silent. The button on Home does the same.",
        )}
      />
      <PercentSetting setting="bigPicturePreviewVolume" label={t("Preview volume")} />
    </Section>
  )),
  card("daily-case", "Daily case", Gift, () => (
    <Section title={t("Daily case")}>
      <ChoiceSetting
        setting="caseAnimation"
        label={t("Opening animation")}
        hint={t(
          "3D drum: the cards spin on a drum in 3D, with light, sparks and a shockwave. Simple: the flat reel, lighter on slower computers.",
        )}
        options={[
          { value: "drum", label: "3D drum" },
          { value: "simple", label: "Simple" },
        ]}
      />
      <PercentSetting setting="caseVolume" label={t("Sound volume")} />
    </Section>
  )),
  card("big-picture-player", "Player", Gamepad2, () => (
    <Section title={t("Player")}>
      <ChoiceSetting
        setting="bigPictureNowPlaying"
        label={t("Song the streamer is playing")}
        hint={t(
          "Floating: above the timeline, and in the corner when the controls hide. Top bar: with the channel. Control bar: among the buttons at the bottom. Needs the streamer to have Spotify connected.",
        )}
        options={[
          { value: "float", label: "Floating" },
          { value: "top", label: t("Top bar") },
          { value: "controls", label: t("Control bar") },
        ]}
      />
      <ChoiceSetting
        setting="bigPictureNowPlayingStyle"
        label={t("Song: look")}
        hint={t(
          "Disc: a spinning record with a ring that fills as the song goes. Minimal: the cover and the words, with a thin line under them.",
        )}
        options={[
          { value: "disc", label: "Disc" },
          { value: "minimal", label: "Minimal" },
        ]}
      />
      <TestSong />
      <ChoiceSetting
        setting="bigPictureNowPlayingSide"
        label={t("Floating song: side")}
        options={[
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ]}
      />
    </Section>
  )),
  card("big-picture-chat", "Chat", Gamepad2, () => (
    <Section title={t("Chat")}>
      <p className="text-2xs text-fog">{t("These apply to Big Picture only. The normal chat keeps its own settings.")}</p>
      <ChoiceSetting
        setting="bigPictureChat"
        label={t("Chat style")}
        hint={t(
          "Captions: big lines, the message you are on is marked. Detail panel: compact lines, the message you are on is read large below.",
        )}
        options={[
          { value: "captions", label: "Captions" },
          { value: "detail", label: t("Detail panel") },
        ]}
      />
      <ChoiceSetting
        setting="bigPictureChatSize"
        label={t("Chat text size")}
        options={[
          { value: "compact", label: "Compact" },
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
        ]}
      />
      <ChoiceSetting
        setting="bigPictureChatSpacing"
        label={t("Space between messages")}
        options={[
          { value: "tight", label: "Tight" },
          { value: "normal", label: "Normal" },
          { value: "loose", label: "Airy" },
        ]}
      />
      <Toggle setting="bigPictureChatTimestamps" label={t("Timestamps")} />
      <Toggle setting="bigPictureChatSmooth" label={t("Smooth messages")} hint={t("New messages fade in instead of popping up")} />
      <Toggle setting="bigPictureChatKicks" label={t("Kicks gifts in chat")} hint={t("A card for each gift of Kicks")} />
      <Toggle setting="bigPictureChatDeleted" label={t("Show deleted messages")} />
    </Section>
  )),
  card("big-picture-keys", "Controls", Keyboard, () => <BigPictureShortcuts />),
  card("updates", "Automatic updates", Download, () => <UpdatesSection />),
  card("nightly", "SideKick Nightly", Moon, () => <NightlySection />),
  card("update-previews", "Update previews", Download, () => <UpdatePreviews />),
  card("tips", "Tips", Lightbulb, () => <TipsSection />),
  card("version-history", "Version history", History, () => <VersionHistory />),
  card("notifications", "Notifications", Settings2, () => (
    <Section title={t("Notifications")}>
      <Toggle setting="liveNotifications" label={t("Notify me when a channel I follow goes live")} />
      <ChoiceSetting
        setting="liveNotificationsFor"
        label={t("Notify me about")}
        hint={t("Favorites are the channels you starred. Applies to go-live alerts only.")}
        options={[
          { value: "all", label: t("All followed") },
          { value: "favorites", label: t("Favorites only") },
        ]}
      />
      <ChoiceSetting
        setting="notificationSound"
        label={t("Notification sound")}
        hint={t("Played by {os} with a notification shown while the app is in the background. Use Test to hear it.", { os: osName() })}
        options={[
          { value: "default", label: "Default" },
          { value: "im", label: "Message" },
          { value: "mail", label: "Mail" },
          { value: "reminder", label: "Reminder" },
          { value: "sms", label: "SMS" },
          { value: "off", label: "Off" },
        ]}
      />
    </Section>
  )),
  card("favorites", "Favorite channels", Star, () => <FavoritesSettings />),
  card("hidden-channels", "Hidden channels", EyeOff, () => <HiddenChannelsSettings />),
  card("streamer-features", "Streamer features", Music, () => (
    <Section title={t("Streamer features")}>
      <ChoiceSetting
        setting="nowPlayingStyle"
        label={t("What the streamer listens to")}
        hint={t("For streamers who connected their Spotify. Record: a spinning record beside the buttons. Pill: among the stream's tags.")}
        options={[
          { value: "vinyl", label: "Record" },
          { value: "pill", label: "Pill" },
          { value: "off", label: "Hidden" },
        ]}
      />
    </Section>
  )),
  card("shortcuts", "Shortcuts", Keyboard, () => (
    <>
      <HotkeySettings />
      <ShortcutsTab />
    </>
  )),
  card("playback", "Playback", MonitorPlay, () => (
    <Section title={t("Playback")}>
      <Toggle setting="autoplay" label={t("Start streams automatically")} />
      <Toggle setting="lowLatency" label={t("Low latency")} hint={t("Closer to live, may rebuffer more")} />
      <ChoiceSetting
        setting="videoFit"
        label={t("Video size")}
        hint={t(
          "Fit shows the whole picture. Zoom crops the edges to fill the area. Fill stretches the picture to the area. Also a button in the player.",
        )}
        options={[
          { value: "fit", label: "Fit" },
          { value: "zoom", label: "Zoom" },
          { value: "fill", label: "Fill" },
        ]}
      />
      <Toggle
        setting="clipPreviewSound"
        label={t("Sound in clip previews")}
        hint={t(
          "Clips and videos play with sound while you rest on their card, and the stream goes quiet meanwhile. Off keeps the previews silent and the stream playing.",
        )}
      />
      <Toggle
        setting="clipWatchStreamSound"
        label={t("Stream sound while watching a clip")}
        hint={t("The stream keeps playing with sound under an open clip. Also a button in the clip's window.")}
      />
      <Toggle
        setting="clipCreateStreamSound"
        label={t("Stream sound while making a clip")}
        hint={t("The stream keeps playing with sound while you cut a clip. Also a button in the clip editor.")}
      />
      <AudioEnhancerSetting />
      <MediaKeysSetting />
      {ambientSupported() && (
        <Toggle setting="ambient" label={t("Ambient glow")} hint={t("A soft glow behind the video, in its colours")} />
      )}
      <Toggle setting="embedPlayer" label={t("Use Kick's embedded player instead")} hint={t("Max 720p, no mini player")} />
    </Section>
  )),
  card("performance", "Performance", MonitorPlay, () => (
    <Section title={t("Performance")}>
      <GpuAccelerationSetting />
      <VideoDecodeSetting />
      <VideoEngineSetting />
    </Section>
  )),
  card("mini-player", "Mini player", MonitorPlay, () => <MiniPlayerSection />),
  card("twitch-drops", "Twitch drops", Gift, () => <TwitchDropsSection />),
  card("latency", "Latency", MonitorPlay, () => (
    <Section title={t("Latency")}>
      <Toggle setting="showLatency" label={t("Show stream latency above chat")} />
      <Toggle setting="latencyReducer" label={t("Speed up playback slightly to stay close to live")} />
      <LatencyReducerSettings />
    </Section>
  )),
  card("test-events", "Test events", FlaskConical, () => <TestEventsSections />),
  card("audio-only", "Audio only", MonitorPlay, () => (
    <Section title={t("Audio only")}>
      <ChoiceSetting
        setting="audioModeQuality"
        label={t("Quality")}
        hint={t("Stream quality loaded while audio only is on")}
        options={[
          { value: 160, label: "160p" },
          { value: 360, label: "360p" },
          { value: 480, label: "480p" },
          { value: 720, label: "720p" },
        ]}
      />
    </Section>
  )),
];

const ADVANCED_TABS: SettingsTab[] = [
  card("kick-app", "Developer app", KeyRound, () => <KickAppSection />),
  card("logs", "Logs & diagnostics", ScrollText, () => <DiagnosticsSection />),
  card("error-pages", "Error pages", TriangleAlert, () => <ErrorPagesSection />),
];

/** Pinned to the very bottom of the sidebar, apart from the other pages. */
const ABOUT_PAGE: SettingsPage = {
  id: "about",
  label: "About SideKick",
  icon: Info,
  description: "Version, who made SideKick and how it connects to Kick.",
  groups: [
    card("about-sidekick", "About SideKick", Info, () => (
      <>
        <AboutHero />
        <Thanks />
        <Section title={t("Setup tour")}>
          <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
            <span className="flex min-w-0 flex-col gap-0.5">
              {t("Run the first-time tour again")}
              <span className="text-2xs text-fog">{t("The short walk through the player, chat and notification settings")}</span>
            </span>
            <Button
              size="sm"
              onClick={() => {
                closeSettings();
                openOnboarding();
              }}
            >
              {t("Start the tour")}
            </Button>
          </div>
        </Section>
        <IntegrationsSection />
      </>
    )),
  ],
};

const pick = (tabs: readonly SettingsTab[], id: string): SettingsTab => {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) throw new Error(t("Unknown settings tab {id}", { id: id }));
  return tab;
};
const picks = (tabs: readonly SettingsTab[], ids: string[]) => ids.map((id) => pick(tabs, id));

/** Blocks of the Chat page, in order: chat, typing, highlights, 7TV, moderation and lists. */
const CHAT_BLOCKS: SettingsTab[] = [
  ...picks(CHAT_TABS, ["identity", "messages", "typing", "emotes", "highlights"]),
  ...picks(LIST_TABS, ["friends", "muted", "copypastas", "scheduled"]),
  pick(CHAT_TABS, "moderation"),
  pick(LIST_TABS, "stats"),
  card("chat-reset", "Reset", RotateCcw, () => <ResetChatSection />),
];

/** The sidebar: a few pages, each unfolding the blocks it holds as a list. */
const PAGES: SettingsPage[] = [
  {
    id: "general",
    label: "General",
    icon: Settings2,
    get description() {
      return t("Size of the app, the tray, notifications and keys.");
    },
    groups: picks(APP_TABS, [
      "appearance",
      "window",
      "notifications",
      "daily-case",
      "favorites",
      "hidden-channels",
      "streamer-features",
      "shortcuts",
    ]),
  },
  {
    id: "big-picture-page",
    get label() {
      return t("Big Picture");
    },
    icon: Gamepad2,
    get description() {
      return t("The layout for the couch: opening it, previews and sound, and the chat.");
    },
    groups: picks(APP_TABS, [
      "big-picture",
      "big-picture-sound",
      "daily-case",
      "big-picture-player",
      "big-picture-chat",
      "big-picture-keys",
    ]),
  },
  {
    id: "player",
    label: "Player",
    icon: MonitorPlay,
    description: "Playback, performance, the mini player, latency and audio only.",
    groups: picks(APP_TABS, [
      "playback",
      "performance",
      "mini-player",
      ...(platform === "linux" ? [] : ["twitch-drops"]),
      "latency",
      "audio-only",
    ]),
  },
  {
    id: "chat",
    label: "Chat",
    icon: MessageSquareText,
    description: "Messages, typing, emotes, highlights, your lists and moderation.",
    groups: CHAT_BLOCKS,
  },
  {
    id: "account",
    label: "Account",
    icon: UserRound,
    get description() {
      return t("Your Kick sign-in and the developer app this client uses.");
    },
    groups: [pick(APP_TABS, "kick-account"), pick(ADVANCED_TABS, "kick-app")],
  },
  {
    id: "advanced",
    label: "Advanced",
    icon: Wrench,
    get description() {
      return t(
        "Logs and diagnostics, to attach when something breaks, test events and update previews to see how alerts look, and the error pages.",
      );
    },
    groups: [
      pick(ADVANCED_TABS, "logs"),
      pick(APP_TABS, "test-events"),
      pick(APP_TABS, "update-previews"),
      pick(ADVANCED_TABS, "error-pages"),
    ],
  },
];

/** Pinned to the bottom of the sidebar, above About. */
const UPDATES_PAGE: SettingsPage = {
  id: "updates",
  label: "Updates",
  icon: Download,
  get description() {
    return t("Automatic updates, and what changed in each version.");
  },
  groups: picks(APP_TABS, ["updates", "nightly", "version-history"]),
};

/** Pinned to the bottom of the sidebar, above Updates: the animated how-to tips, to play again. */
const TIPS_PAGE: SettingsPage = {
  id: "tips-page",
  get label() {
    return t("Tips");
  },
  icon: Lightbulb,
  get description() {
    return t("The animated tips that come with updates, to play again any time.");
  },
  groups: picks(APP_TABS, ["tips"]),
};

/** Pinned to the bottom of the sidebar, above Tips: applying for SideKick Partner, the music, and (for admins) the applications. */
const PARTNER_PAGE: SettingsPage = {
  id: "partner",
  get label() {
    return t("SideKick Partner");
  },
  icon: BadgeCheck,
  get description() {
    return t("For streamers: a badge, a spot on Home and your music under the stream.");
  },
  groups: [card("partner-card", "SideKick Partner", BadgeCheck, () => <PartnerSettings />)],
};

/** Pinned to the bottom of the sidebar, above SideKick Partner: supporting SideKick and the look it brings. */
const SUPPORT_PAGE: SettingsPage = {
  id: "support",
  get label() {
    return t("Support");
  },
  icon: Heart,
  get description() {
    return t(
      "Your support pays for developing the app. Everything in SideKick stays free, and supporters get a thank-you in how they look.",
    );
  },
  groups: [card("support-card", "Support", Heart, () => <SupportSettings />)],
};

const ALL_PAGES = [...PAGES, SUPPORT_PAGE, PARTNER_PAGE, TIPS_PAGE, UPDATES_PAGE, ABOUT_PAGE];

/** What a search matches, besides a block's name: the settings and cards inside it. */
const KEYWORDS: Record<string, string> = {
  appearance: "ui scale zoom text size font appearance",
  window: "tray close minimise background",
  "big-picture": "big picture couch tv keyboard arrows controller fullscreen layout start",
  "big-picture-sound": "big picture preview sound audio mute hero autoplay tiles hover volume",
  "big-picture-keys": "big picture controls keys keyboard shortcuts help arrows player volume seek",
  "daily-case": "daily case reward open animation drum 3d reel simple low end slow pc sound volume collectible",
  "big-picture-player": "big picture player song spotify now playing lanyard position controls top floating corner",
  "big-picture-chat": "big picture chat style captions detail panel couch",
  updates: "update upgrade automatic auto check new version install restart",
  nightly: "nightly preview beta early test second app newest",
  "update-previews": "update preview alert dialog notes what is new test 9.9.9",
  "version-history": "changelog release notes versions history what changed",
  tips: "tips tutorial help how to guide animation panels tabs middle click wheel drag multistream hide channel",
  notifications: "live notify notifications sound favorites",
  favorites: "favorites favourite star pin order sidebar drag sort rearrange channels",
  "hidden-channels": "hidden hide channels streamers sidebar unhide show right click",
  shortcuts: "keys keyboard hotkeys bind change theatre mute fullscreen moderator dashboard shift ctrl click reply copy message",
  playback:
    "clip preview hover stream sound mute autoplay low latency ambient glow embedded player video size fit zoom fill crop stretch aspect media keys spotify play pause",
  performance: "decode hardware software gpu cpu video rendering amd black screen flicker acceleration graphics",
  "mini-player": "picture in picture floating window",
  latency: "latency reducer speed up delay automatic adapt reserve buffer stalls smooth",
  "audio-only": "audio only quality headphones",
  "error-pages": "error page crash meme funny not found 404 broken preview test",
  "test-events": "test preview sub subscription resub gift gifted kicks raid reward points notification alert go live sound confetti",
  identity: "identity name colour color badges show hide global channel preview",
  messages:
    "timestamps font size smooth messages images blur rate limit counter chat width layout fullscreen overlay opacity combos flying emotes combo counter",
  typing:
    "emote suggestions enter picks tab replace space smooth caret cursor typing sound volume keyboard click quick emote bar favourites most used rows send on click ctrl click repeat",
  emotes: "7tv emotes cosmetics paints badges personal emotes",
  highlights: "mentions highlight sound words notification volume",
  friends: "friends star nickname note",
  muted: "mute muted silence silenced block ignore hide user",
  copypastas: "copypasta saved messages pinned",
  scheduled: "scheduled messages timer hourly",
  moderation: "mod quick actions position above row timeout ban delete pin shortcuts commands",
  stats: "channel stats combo top emotes chatters",
  "chat-reset": "reset defaults restore chat settings",
  "kick-account": "sign in sign out follows sync login",
  "partner-card": "partner sidekick partner streamer badge apply application spotify discord lanyard music approve",
  "support-card": "support supporter donate pay subscription cancel receipt heart badge colours look card frame flag twitch",
  "kick-app": "developer app client id secret credentials",
  logs: "diagnostics log errors report copy detailed verbose debug",
  "about-sidekick": "version update integrations how it connects",
};

interface SearchHit {
  page: SettingsPage;
  group: SettingsTab;
}

function searchSettings(query: string): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: Array<SearchHit & { score: number }> = [];
  for (const page of ALL_PAGES) {
    for (const group of page.groups) {
      const name = `${page.label} ${group.label}`.toLowerCase();
      const haystack = `${name} ${group.description} ${KEYWORDS[group.id] ?? ""}`.toLowerCase();
      if (!words.every((w) => haystack.includes(w))) continue;
      // Matches in a name rank above matches deeper in.
      const score = words.filter((w) => name.includes(w)).length;
      hits.push({ page, group, score });
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** Finds the page a settings id belongs to (a page's own id, or one of its blocks') and the block to scroll to. */
function resolveTab(tabId: string): { page: SettingsPage; groupId: string | null } {
  const direct = ALL_PAGES.find((p) => p.id === tabId);
  if (direct) return { page: direct, groupId: null };
  const owner = ALL_PAGES.find((p) => p.groups.some((g) => g.id === tabId));
  if (owner) return { page: owner, groupId: tabId };
  return { page: PAGES[0]!, groupId: null };
}

const groupElementId = (id: string) => `settings-group-${id}`;
/** Where a block settles when scrolled to, and how near the top counts as "in" it. */
const SCROLL_OFFSET_PX = 96;

function scrollToGroup(body: HTMLElement | null, id: string, smooth: boolean): void {
  const el = document.getElementById(groupElementId(id));
  if (!body || !el) return;
  const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  body.scrollTo({ top, behavior: smooth && !reduce ? "smooth" : "auto" });
}

/** All settings in one dialog: pages in a sidebar (a long page unfolds its blocks under it), over whatever is on screen. */
export function SettingsDialog() {
  const tabId = useSettingsDialog((s) => s.tab);
  if (tabId === null) return null;
  return <Dialog tabId={tabId} />;
}

function Dialog({ tabId }: { tabId: string }) {
  const { page, groupId } = resolveTab(tabId);
  const bigPicture = useUi((s) => s.bigPicture);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(groupId ?? page.groups[0]?.id ?? null);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => searchSettings(query), [query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A layer open inside the dialog (a dropdown, the emote picker) closes first.
      if (event.key === "Escape" && !document.querySelector("[data-escape-layer]")) {
        event.stopPropagation();
        if (searchRef.current && document.activeElement === searchRef.current && query) setQuery("");
        else closeSettings();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [query]);

  // Opening a page, or a block of one, from outside (the chat's gear, a search hit) lands on it.
  useEffect(() => {
    setActive(groupId ?? page.groups[0]?.id ?? null);
    if (groupId) scrollToGroup(bodyRef.current, groupId, false);
    else bodyRef.current?.scrollTo({ top: 0 });
  }, [page, groupId]);

  // The block being read stays lit in the drawer while the page scrolls.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || page.groups.length < 2) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = body.getBoundingClientRect().top;
      let current = page.groups[0]!.id;
      for (const group of page.groups) {
        const el = document.getElementById(groupElementId(group.id));
        if (el && el.getBoundingClientRect().top - top <= SCROLL_OFFSET_PX) current = group.id;
      }
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4) current = page.groups[page.groups.length - 1]!.id;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      body.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [page]);

  const goToGroup = (id: string) => {
    setActive(id);
    scrollToGroup(bodyRef.current, id, true);
  };
  const goToTop = () => bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });

  const openHit = (hit: SearchHit) => {
    setQuery("");
    if (hit.page.id === page.id) {
      setActive(hit.group.id);
      scrollToGroup(bodyRef.current, hit.group.id, true);
    } else {
      openSettings(hit.group.id);
    }
  };

  const anyHeadings = page.groups.some((g) => !g.bare);
  if (bigPicture)
    return (
      <BigPictureSettings
        pages={PAGES}
        pinned={[SUPPORT_PAGE, PARTNER_PAGE, TIPS_PAGE, UPDATES_PAGE, ABOUT_PAGE]}
        page={page}
        bodyRef={bodyRef}
      />
    );
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={t("Settings")}
      onPointerDown={(e) => e.target === e.currentTarget && closeSettings()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 max-md:p-2 motion-safe:animate-[fade-in_150ms_var(--ease-out-quick)]"
    >
      {/* A container: in a narrow window (the popped-out chat) the sidebar becomes a strip of pages on top. */}
      <div className="@container flex h-[min(720px,100%)] w-[min(940px,100%)] overflow-hidden rounded-2xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]">
        <div className="flex h-full min-h-0 min-w-0 flex-1 @max-2xl:flex-col">
          <nav
            aria-label={t("Settings sections")}
            className="flex w-56 shrink-0 flex-col overflow-y-auto border-r border-seam bg-ink/40 p-2.5 @max-2xl:max-h-[40%] @max-2xl:w-full @max-2xl:shrink-0 @max-2xl:border-r-0 @max-2xl:border-b"
          >
            <p className="px-2.5 pt-1.5 pb-2 font-display @max-2xl:hidden text-[0.9375rem] font-semibold tracking-[-0.01em] text-paper">
              {t("Settings")}
            </p>
            <label className="relative mb-2 block">
              <Search
                animateOnHover
                animateOnTap
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fog"
              />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && hits[0] && openHit(hits[0])}
                placeholder={t("Search settings")}
                aria-label={t("Search settings")}
                className="h-8 w-full rounded-lg border border-seam bg-ink pr-2.5 pl-8 text-[0.8125rem] text-paper outline-none placeholder:text-fog focus:border-white/25"
              />
            </label>
            {query.trim() ? (
              <SearchResults hits={hits} onOpen={openHit} />
            ) : (
              <>
                <div className="flex flex-col gap-0.5 @max-2xl:flex-row @max-2xl:flex-wrap">
                  {PAGES.map((p) => (
                    <PageItem key={p.id} page={p} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} />
                  ))}
                </div>
                <div className="mt-auto flex flex-col gap-0.5 pt-3 @max-2xl:mt-0 @max-2xl:flex-row @max-2xl:flex-wrap @max-2xl:pt-0">
                  <PageItem page={SUPPORT_PAGE} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} flat />
                  <PageItem page={PARTNER_PAGE} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} flat />
                  <PageItem page={TIPS_PAGE} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} flat />
                  <PageItem page={UPDATES_PAGE} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} flat />
                  <PageItem page={ABOUT_PAGE} current={page.id} active={active} onGroup={goToGroup} onTop={goToTop} />
                </div>
              </>
            )}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 @max-2xl:px-4 @max-2xl:pt-3 @max-2xl:pb-3">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.01em] text-paper">{t(page.label)}</h2>
                <p className="mt-0.5 text-xs text-fog">{t(page.description)}</p>
              </div>
              <button
                type="button"
                onClick={closeSettings}
                aria-label={t("Close settings")}
                title={t("Close (Esc)")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <X animateOnHover animateOnTap className="size-4" />
              </button>
            </header>
            <div
              ref={bodyRef}
              key={page.id}
              className={cn(
                "flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 @max-2xl:px-3 @max-2xl:pb-3 motion-safe:animate-[fade-in_120ms_ease-out]",
                anyHeadings ? "gap-9" : "gap-4",
              )}
            >
              {page.groups.map((group) => (
                <div key={group.id} id={groupElementId(group.id)} className="flex flex-col gap-4">
                  {!group.bare && (
                    <div className="flex flex-col gap-0.5 border-b border-seam/70 pb-2">
                      <h3 className="text-[0.9375rem] font-semibold tracking-[-0.01em] text-paper">{t(group.label)}</h3>
                      {group.description && <p className="text-xs text-fog">{t(group.description)}</p>}
                    </div>
                  )}
                  {group.render()}
                </div>
              ))}
              {/* Room below the last block, so it can scroll up to the top like the others. */}
              {page.groups.length > 1 && <div aria-hidden className="h-[40vh] shrink-0" />}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A page in the sidebar; the open one with three or more blocks unfolds them as a list. */
function PageItem({
  page,
  current,
  active,
  onGroup,
  onTop,
  flat = false,
}: {
  page: SettingsPage;
  current: string;
  active: string | null;
  onGroup(id: string): void;
  onTop(): void;
  /** Never unfolds into a list of its blocks, whatever it holds. */
  flat?: boolean;
}) {
  const Icon = page.icon;
  const isCurrent = page.id === current;
  // A page with one block has nothing to list; only two or more unfold.
  const drawer = !flat && page.groups.length >= 2;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => (isCurrent ? onTop() : openSettings(page.id))}
        aria-current={isCurrent ? "page" : undefined}
        aria-expanded={drawer ? isCurrent : undefined}
        className={cn(
          "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[0.8125rem] transition-colors duration-100",
          isCurrent ? "bg-signal-soft font-medium text-signal" : "text-mist hover:bg-hover hover:text-paper",
        )}
      >
        <Icon className="size-4 shrink-0" />
        <span className="flex-1">{t(page.label)}</span>
        {page.id === "partner" && <PendingDot />}
        {page.id === "support" && <BoxDot />}
        {drawer && (
          <ChevronRight
            animateOnHover
            animateOnTap
            className={cn("size-3.5 shrink-0 @max-2xl:hidden transition-transform duration-200 ease-out-quick", isCurrent && "rotate-90")}
          />
        )}
      </button>
      {drawer && (
        <div
          className={cn(
            "grid transition-[grid-template-rows] duration-200 ease-out-quick @max-2xl:hidden",
            isCurrent ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
          aria-hidden={!isCurrent}
        >
          <div className="overflow-hidden">
            <ul className="mt-0.5 mb-1 ml-[1.15rem] flex flex-col gap-px border-l border-seam pl-2">
              {page.groups.map((group) => (
                <li key={group.id}>
                  <button
                    type="button"
                    tabIndex={isCurrent ? 0 : -1}
                    onClick={() => onGroup(group.id)}
                    aria-current={isCurrent && active === group.id ? "location" : undefined}
                    className={cn(
                      "w-full rounded-md px-2 py-1 text-left text-xs transition-colors duration-100",
                      isCurrent && active === group.id ? "bg-hover font-medium text-paper" : "text-fog hover:bg-hover/60 hover:text-paper",
                    )}
                  >
                    {t(group.label)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function SearchResults({ hits, onOpen }: { hits: SearchHit[]; onOpen(hit: SearchHit): void }) {
  if (hits.length === 0) return <p className="px-2.5 py-2 text-xs text-fog">{t("No settings match.")}</p>;
  return (
    <ul className="flex flex-col gap-0.5" aria-label={t("Search results")}>
      {hits.map((hit) => (
        <li key={hit.group.id}>
          <button
            type="button"
            onClick={() => onOpen(hit)}
            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition-colors duration-100 hover:bg-hover"
          >
            <span className="text-[0.8125rem] text-paper">{t(hit.group.label)}</span>
            <span className="text-2xs text-fog">{t(hit.page.label)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The app's look; the GTA VI theme brings its own loading screen and Home pictures, each switchable. */
function ThemeSettings() {
  const theme = useSettings((s) => s.theme);
  return (
    <>
      <ThemePicker />
      <Toggle
        setting="partnerBackgrounds"
        label={t("Channel backgrounds from partners")}
        hint={t(
          "SideKick partners can give their channel page and its chat a background. Off shows your theme there; blocks keep the partner's colours.",
        )}
      />
      {theme === "sidekick" && (
        <Toggle setting="themeArt" label={t("Own mouse pointer")} hint={t("The app's own mouse pointer. Off keeps the system's.")} />
      )}
      {theme === "stargazing" && (
        <Toggle
          setting="themeArt"
          label={t("Moving sky")}
          hint={t("Stars drifting behind the whole app, with a shooting star now and then. Off keeps only the colours.")}
        />
      )}
      {theme === "tsushima" && (
        <Toggle
          setting="themeArt"
          label={t("Samurai and falling leaves")}
          hint={t(
            "The key art behind the app, with burning maple leaves falling through it on Home. Off keeps only the colours and lettering.",
          )}
        />
      )}
      {theme === "metro" && (
        <Toggle
          setting="themeArt"
          label={t("Key art, embers and snow")}
          hint={t(
            "The key art behind the app, with embers rising from the fire and snow drifting in from the ruins on Home. Off keeps only the colours and lettering.",
          )}
        />
      )}
      {theme === "doomsday" && (
        <Toggle
          setting="themeArt"
          label={t("Pictures on Home")}
          hint={t("The storm and the premiere countdown on Home, and its lightning. Off keeps only the colours.")}
        />
      )}
      {theme === "gta6" && (
        <>
          <ChoiceSetting
            setting="themeSplash"
            label={t("Loading screen")}
            hint={t("Shown while the app starts. Off shows the usual one.")}
            options={[
              { value: "sunset", label: t("Sunset") },
              { value: "poster", label: t("Poster") },
              { value: "off", label: t("Off") },
            ]}
          />
          <Toggle
            setting="themeArt"
            label={t("Pictures on Home")}
            hint={t("Key art and the release countdown on Home, the sunset in the title bar. Off keeps only the colours.")}
          />
        </>
      )}
    </>
  );
}

/** A percentage picked from a few steps, as a segmented control. */
function ScaleSetting({
  setting,
  label,
  hint,
  values,
}: {
  setting: "uiScale" | "textScale";
  label: string;
  hint: string;
  values: readonly number[];
}) {
  const current = useSettings((s) => s[setting]);
  return (
    <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      <span className="flex min-w-0 flex-col gap-0.5">
        {t(label)}
        <span className="text-2xs leading-snug text-fog">{t(hint)}</span>
      </span>
      <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={label}>
        {values.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={Math.abs(current - value) < 0.001}
            onClick={() => updateSettings({ [setting]: value })}
            className={cn(
              "rounded-md px-2.5 py-1 font-mono text-xs font-medium tabular whitespace-nowrap transition-colors",
              Math.abs(current - value) < 0.001 ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
            )}
          >
            {Math.round(value * 100)}%
          </button>
        ))}
      </div>
    </div>
  );
}

function TwitchDropsSection() {
  return (
    <Section title={t("Twitch drops")}>
      <Toggle
        setting="twitchDrops"
        label={t("Collect Twitch drops")}
        hint={t("While you watch a stream with drops, a hidden Twitch page plays it too in the lowest quality, so Twitch counts the time")}
      />
    </Section>
  );
}

function MiniPlayerSection() {
  return (
    <Section title={t("Mini player")}>
      <Toggle
        setting="miniPlayer"
        label={t("Keep watching in a mini player")}
        hint={t("When you leave a stream it keeps playing in a small window you can move, resize and close")}
      />
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex flex-col gap-0.5">
          {t("Position and size")}
          <span className="text-2xs text-fog">
            {t("Drag it anywhere and it snaps to the nearest corner · resize it from its inner corner")}
          </span>
        </span>
        <Button size="sm" variant="ghost" onClick={resetMiniPlayerLayout}>
          {t("Reset")}
        </Button>
      </div>
    </Section>
  );
}

type NumberSettingKey = "reducerMinRate" | "reducerMaxRate" | "reducerMinThreshold" | "reducerMaxThreshold";

const REDUCER_FIELDS: Array<{ setting: NumberSettingKey; label: string; unit: string; min: number; max: number; step: number }> = [
  {
    setting: "reducerMinRate",
    get label() {
      return t("Speed when slightly behind");
    },
    unit: "×",
    min: 1,
    max: 2,
    step: 0.01,
  },
  {
    setting: "reducerMaxRate",
    get label() {
      return t("Speed when far behind");
    },
    unit: "×",
    min: 1,
    max: 2,
    step: 0.01,
  },
  {
    setting: "reducerMinThreshold",
    get label() {
      return t("Start speeding up above");
    },
    unit: "s",
    min: 0,
    max: 30,
    step: 0.1,
  },
  {
    setting: "reducerMaxThreshold",
    get label() {
      return t("Full speed above");
    },
    unit: "s",
    min: 0,
    max: 30,
    step: 0.1,
  },
];

function LatencyReducerSettings() {
  const enabled = useSettings((s) => s.latencyReducer);
  const auto = useSettings((s) => s.latencyAuto) && canFollowStream();
  if (!enabled) return null;
  // The automatic target replaces the two thresholds; the speeds apply either way.
  const fields = auto ? REDUCER_FIELDS.filter((field) => field.unit === "×") : REDUCER_FIELDS;
  return (
    <div className="flex flex-col gap-2 border-l border-seam pl-4">
      {canFollowStream() && (
        <Toggle
          setting="latencyAuto"
          label={t("Adapt to the stream")}
          hint={t("Close to live when the stream is steady, a bigger buffer when its upload falters")}
        />
      )}
      {auto && <LatencyReserveSetting />}
      {fields.map((field) => (
        <NumberSetting key={field.setting} {...field} />
      ))}
    </div>
  );
}

function NumberSetting({ setting, label, unit, min, max, step }: (typeof REDUCER_FIELDS)[number]) {
  const value = useSettings((s) => s[setting]);
  const [draft, setDraft] = useState(String(value));

  const commit = () => {
    const parsed = Number(draft.replace(",", "."));
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) updateSettings({ [setting]: parsed });
    else setDraft(String(value));
  };

  return (
    <label className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      {t(label)}
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="h-8 w-20 rounded-lg border border-seam bg-ink px-2 text-right font-mono text-xs text-paper tabular outline-none focus:border-signal-line"
        />
        <span className="w-3 text-xs text-fog">{unit}</span>
      </span>
    </label>
  );
}

function AccountSection() {
  const { phase, user, error } = useSession();
  const kickSession = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const finishHint = useFinishSigningInHint(".");
  return (
    <Section title={t("Kick account")}>
      {phase === "signed_in" && user ? (
        <>
          <div className="flex items-center gap-3">
            <Avatar src={user.avatarUrl} name={user.name} size={36} />
            <span className="flex-1 text-[0.8125rem] font-medium text-paper">{user.name}</span>
            <Button onClick={() => void signOut()}>{t("Sign out")}</Button>
          </div>
          {/* Without the in-app sign-in (Linux with no browser) there is no kick.com session; the note below the section says why. */}
          {kickSessionPossible && (
            <div className="flex items-center gap-3 rounded-lg bg-ink/50 px-3 py-2.5">
              <span className={cn("size-2 shrink-0 rounded-full", kickSession === "connected" ? "bg-signal" : "bg-amber")} />
              <span className="flex-1 text-xs text-mist">
                {kickSession === "connected"
                  ? t("Follows sync with your Kick account.")
                  : t("Follows aren't synced — this sign-in didn't include kick.com. Sign in again to sync them.")}
              </span>
              {kickSession !== "connected" && (
                <Button size="sm" variant="primary" onClick={() => void signIn()}>
                  {t("Sign in again")}
                </Button>
              )}
            </div>
          )}
        </>
      ) : phase === "signing_in" ? (
        <div className="flex items-center gap-3">
          <span className="flex-1 text-xs text-fog">{finishHint}</span>
          <Button onClick={cancelSignIn}>{t("Cancel")}</Button>
        </div>
      ) : phase === "restoring" ? (
        <div className="flex items-center gap-3">
          <p className="flex-1 text-xs text-fog">{t("Reconnecting to your Kick session…")}</p>
          <Button size="sm" onClick={() => void signIn()}>
            {t("Sign in again")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="flex-1 text-xs text-fog">
              {t("Sign in to chat and sync your follows. Watching works without an account.")}
            </span>
            <Button variant="primary" onClick={() => void signIn()} disabled={phase === "setup"}>
              {t("Sign in with Kick")}
            </Button>
          </div>
          {kickSessionPossible && (
            <button
              type="button"
              onClick={() => void signIn("browser")}
              disabled={phase === "setup"}
              className="self-start text-2xs text-fog underline decoration-seam-strong underline-offset-4 hover:text-mist"
            >
              {t("Sign in with your web browser instead (chat only, follows won't sync)")}
            </button>
          )}
        </>
      )}
      {error && <p className="text-xs text-alert">{describeError(error)}</p>}
      <p className="text-2xs leading-relaxed text-fog">
        {platform === "windows"
          ? t(
              "Signing in opens kick.com in an app window (Google sign-in works there). The kick.com session that syncs your follows is kept in Windows Credential Manager and gives this app full access to your account.",
            )
          : !kickSessionPossible
            ? noFollowsOnLinuxHint()
            : t(
                "Signing in opens kick.com in your Firefox or Chromium (Google sign-in works there). The kick.com session that syncs your follows is kept in {store} and gives this app full access to your account.",
                { store: secretStoreName() },
              )}
      </p>
    </Section>
  );
}

function KickAppSection() {
  const { clientId, redirectUri, builtinApp, customApp } = useSession();
  const [replacing, setReplacing] = useState(false);
  const usingBuiltin = builtinApp && !customApp;
  return (
    <Section title={t("Developer app")}>
      {usingBuiltin ? (
        <p className="text-xs text-fog">
          {t(
            "This build comes with its own Kick app, so there is nothing to set up: just sign in. You can still use your own app instead, for example when developing.",
          )}
        </p>
      ) : (
        <>
          <p className="text-xs text-fog">
            {t("Connected app")} <span className="font-mono text-mist">{clientId ?? "—"}</span>
            {t(". Its redirect URL must be:")}
          </p>
          <CopyField value={redirectUri} label={t("redirect URL")} />
        </>
      )}
      {replacing ? (
        <>
          <CopyField value={redirectUri} label={t("redirect URL")} />
          <AppCredentialsForm submitLabel={customApp ? t("Replace app") : t("Use this app")} />
        </>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setReplacing(true)}>
            {usingBuiltin ? t("Use my own app") : t("Use a different app")}
          </Button>
          {(customApp || !builtinApp) && (
            <Button size="sm" variant="ghost" onClick={() => void clearAppCredentials()}>
              {builtinApp ? t("Back to the built-in app") : t("Disconnect app")}
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}

const INTEGRATIONS: Array<{ name: string; source: string; official: boolean }> = [
  {
    name: "Sign-in, channels, live status, sending chat",
    get source() {
      return t("Kick public API");
    },
    official: true,
  },
  {
    name: "Video",
    get source() {
      return t("Stream URL from Kick website API (undocumented)");
    },
    official: false,
  },
  {
    get name() {
      return t("Reading chat");
    },
    get source() {
      return t("Kick website chat connection (undocumented)");
    },
    official: false,
  },
  {
    name: "Follows, Follow button",
    get source() {
      return t("Kick website API with kick.com sign-in (undocumented)");
    },
    official: false,
  },
  {
    get name() {
      return t("Featured streams");
    },
    get source() {
      return t("Kick web app API (undocumented)");
    },
    official: false,
  },
];

function IntegrationsSection() {
  return (
    <Section title={t("How this app connects to Kick")}>
      <ul className="flex flex-col gap-2">
        {INTEGRATIONS.map((item) => (
          <li key={item.name} className="flex items-baseline justify-between gap-4 text-xs">
            <span className="text-mist">{item.name}</span>
            <span className={item.official ? "text-fog" : "text-amber"}>{item.source}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function DiagnosticsSection() {
  return (
    <Section title={t("Logs and diagnostics")}>
      <p className="text-xs text-fog">
        {t("The app keeps a log of errors and events (tokens are masked). If something breaks, send the report to the developer.")}
      </p>
      <DetailedLogSetting />
      <DiagnosticsActions />
    </Section>
  );
}

/** A made-up song in the player that is open, to see where the pill sits. It goes when the app is closed. */
function TestSong() {
  const on = useNowPlayingDemo();
  return (
    <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
      <span className="flex min-w-0 flex-col gap-0.5">
        {t("Test song")}
        <span className="text-2xs leading-snug text-fog">
          {t("Shows a made-up song in the player you have open, so you can see where it goes. Not saved.")}
        </span>
      </span>
      <Button variant={on ? "primary" : "secondary"} aria-pressed={on} onClick={() => setNowPlayingDemo(!on)}>
        {on ? t("Hide it") : t("Show it")}
      </Button>
    </div>
  );
}
