import { z } from "zod";
import { systemLanguage } from "@/i18n";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { flushPersisted, followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { defaultFeaturedLanguage } from "@/kick/unofficial/featured";
import { SOUND_IDS } from "@/features/chat/chatSounds";
import { TYPING_SOUND_IDS } from "@/features/chat/typingSounds";
import { usePanelSound } from "@/features/player/panelSound";

/**
 * Every setting is declared once here with its default. Adding a setting =
 * one schema field + one default; older stored files fill in from defaults.
 */
const SettingsSchema = z.object({
  // General
  /** The language of the app's texts. */
  language: z.enum(["en", "cs"]),
  /** What the window's close button does: asks, hides into the tray (nothing plays there), or quits. */
  closeAction: z.enum(["ask", "tray", "quit"]),
  /** The sidebar shows names next to the icons. */
  sidebarExpanded: z.boolean(),
  /** The SIDEKICK theme's list of channels on the left shows names, not only pictures. */
  sidePanelOpen: z.boolean(),
  /** That list's width in px with names; null until it is dragged: then the window's width decides. */
  sidePanelWidth: z.number().min(200).max(480).nullable(),
  /** Which platform's channels appear in the sidebar list. */
  sidebarPlatform: z.enum(["all", "kick", "twitch"]),
  /** Channels (keys, see channelKey) left out of the sidebar, from its right-click menu. */
  hiddenChannels: z.array(z.string()),
  /** The app opens in Big Picture, the keyboard-driven layout. Off: the regular layout; Big Picture is switched on by hand. */
  bigPictureAtStart: z.boolean(),
  caseAnimation: z.enum(["drum", "simple"]),
  caseVolume: z.number().min(0).max(1),
  bigPictureFullscreen: z.boolean(),
  bigPictureAsk: z.boolean(),
  bigPictureNowPlaying: z.enum(["float", "top", "controls"]),
  bigPictureNowPlayingSide: z.enum(["right", "left"]),
  bigPictureNowPlayingStyle: z.enum(["disc", "minimal"]),
  bigPictureChat: z.enum(["captions", "detail"]),
  bigPictureChatSize: z.enum(["compact", "small", "medium", "large"]),
  bigPictureChatSpacing: z.enum(["tight", "normal", "loose"]),
  bigPictureChatTimestamps: z.boolean(),
  bigPictureChatKicks: z.boolean(),
  bigPictureChatDeleted: z.boolean(),
  bigPictureChatSmooth: z.boolean(),
  bigPicturePreviewSound: z.boolean(),
  bigPicturePreviewVolume: z.number().min(0).max(1),
  /** Clip and video cards on a channel play their hover preview with sound (and mute the live stream meanwhile). */
  clipPreviewSound: z.boolean(),
  /** The stream keeps its sound while a clip is open, and while one is being made. */
  clipWatchStreamSound: z.boolean(),
  clipCreateStreamSound: z.boolean(),
  liveNotifications: z.boolean(),
  /** Whose go-live alerts: every followed channel, or only the favorites. */
  liveNotificationsFor: z.enum(["all", "favorites"]),
  /** The sound of a native notification, one of the OS's own (see `notificationSoundName`); `off` keeps it silent. */
  notificationSound: z.enum(["default", "im", "mail", "reminder", "sms", "off"]),
  /** New versions: installed automatically between streams, only announced, or never looked for. */
  updateMode: z.enum(["auto", "notify", "off"]),
  /** Anonymous install counter: a random id and the version, every few hours. */
  telemetry: z.boolean(),
  // Player
  autoplay: z.boolean(),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  /** Channels with their volume locked (slug → sound): changing the volume elsewhere leaves them be. */
  channelVolumes: z.record(z.string(), z.object({ volume: z.number().min(0).max(1), muted: z.boolean() })),
  /** Preferred rendition height, or "auto" for adaptive bitrate. */
  quality: z.union([z.literal("auto"), z.number().int().positive()]),
  lowLatency: z.boolean(),
  /** Linux: what plays Kick's live streams (in the main player) and recordings, mpv (native) or WebKit's <video>. Applies on the next load. */
  videoEngine: z.enum(["native", "webkit"]),
  /** Soft glow behind the video, sampled from its colours. */
  ambient: z.boolean(),
  /** Fallback to Kick's embedded player (capped at 720p). */
  embedPlayer: z.boolean(),
  /** Speed playback up slightly while buffered latency is above the thresholds. */
  latencyReducer: z.boolean(),
  /** The latency target follows how evenly the stream arrives; off, the two thresholds below are used as they are. */
  latencyAuto: z.boolean(),
  /** Seconds kept buffered on top of what the stream needs (automatic target). */
  latencyReserve: z.number().min(0.1).max(3),
  reducerMinRate: z.number().min(1).max(2),
  reducerMaxRate: z.number().min(1).max(2),
  reducerMinThreshold: z.number().min(0).max(30),
  reducerMaxThreshold: z.number().min(0).max(30),
  // Home
  /** Language of the featured streams on Home. */
  featuredLanguage: z.string().regex(/^[a-z-]{2,8}$/),
  /** Last language chosen in Browse and on category pages; null = all. */
  browseLanguage: z
    .string()
    .regex(/^[a-z-]{2,8}$/)
    .nullable(),
  // Chat
  chatTimestamps: z.boolean(),
  showLatency: z.boolean(),
  chatFontSize: z.enum(["small", "medium", "large"]),
  chatWidth: z.number().min(280).max(560),
  /** Beside the video or under it; `auto` puts it under in a window taller than wide. */
  chatPlace: z.enum(["auto", "side", "below"]),
  /** The chat's part of the height under the video; null = what the video leaves at full width. */
  chatShare: z.number().min(0.2).max(0.8).nullable(),
  /** Render and offer 7TV emotes (global and the channel's set). */
  emotes7tv: z.boolean(),
  /** Highlight messages that mention you. */
  mentionHighlight: z.boolean(),
  /** 7TV name paints, badges and personal emotes of chatters. */
  sevenTvCosmetics: z.boolean(),
  /** The hearts, painted names, cards and message lines of people who support SideKick. */
  supporterLooks: z.boolean(),
  /** Someone with both a 7TV paint and a SideKick look: show the 7TV one. */
  preferSevenTv: z.boolean(),
  /** Supporters: tell the server "still here" while watching, for the daily box. */
  countBoxTime: z.boolean(),
  /** Show SideKick Dev, Staff, Community Manager and Partner badges in chat. */
  sidekickBadges: z.boolean(),
  /** Signed-in user's own SideKick chat badges they chose to hide from Chat Identity settings. */
  hiddenOwnSidekickBadges: z.array(z.enum(["dev", "staff", "cm", "partner"])),
  /** Where pasted/dropped images and videos from the chat box are uploaded. */
  uploaderPreset: z.enum(["kappalol", "custom"]),
  /** Endpoint URL when `uploaderPreset` is `custom` (https://). */
  uploaderCustomUrl: z.string(),
  /** Multipart form field name for custom uploader (default `file`). */
  uploaderCustomField: z.string(),
  /** Optional single header line for custom uploader (`Header-Name: value`). */
  uploaderCustomHeader: z.string(),
  /** Dot-separated JSON path to the uploaded link (blank = plain-text URL response). */
  uploaderCustomJsonPath: z.string(),
  /** Favourite and most used emotes in a row above the composer. */
  quickEmotes: z.boolean(),
  /** "Emote ×N combo" when several people spam the same emote. */
  comboCounter: z.boolean(),
  /** Copies of a combo's emote float up over chat. */
  flyingEmotes: z.boolean(),
  /** When the emote list opens while typing: on any word, only after ":", or never (Tab still completes). */
  emoteSuggestions: z.enum(["typing", "colon", "off"]),
  /** Enter picks the highlighted suggestion; otherwise Enter always sends and Tab picks. */
  enterSelectsSuggestion: z.boolean(),
  /** How the video fills its area: whole frame with bars (fit), cropped to cover (zoom), or stretched (fill). */
  videoFit: z.enum(["fit", "zoom", "fill"]),
  /** Whether the sound is shaped by the mix below (the button in the player turns it on and off). */
  audioOn: z.boolean(),
  /** The mix: a ready-made one, or the three sliders below ("custom"). "even" is the default: steady loudness. */
  audioPreset: z.preprocess((value) => (value === "off" ? "even" : value), z.enum(["voice", "bass", "treble", "even", "custom"])),
  /** Custom sound: bass and treble in dB (−12 to 12), and how much loud parts are pulled down (0–1). */
  audioBass: z.number().min(-12).max(12),
  audioTreble: z.number().min(-12).max(12),
  audioCompression: z.number().min(0).max(1),
  /** How the open suggestion list is walked: ↑/↓ with Tab picking, or Tab (Shift+Tab back) cycling with Enter picking. */
  suggestionKeys: z.enum(["arrows", "tab"]),
  /** Most used emotes shown in the quick bar (after favourites). */
  quickEmoteCount: z.number().int().min(0).max(20),
  /** Clicking a quick emote sends it right away instead of adding it to the message. */
  sendOnQuickClick: z.boolean(),
  /** New messages fade in instead of appearing at once. */
  smoothMessages: z.boolean(),
  /** Kicks gifts as cards in chat. */
  kicksInChat: z.boolean(),
  /** Subs, gifts, Kicks, reward redemptions and raids in chat: plain lines (minimal), a box as loud as the event (volume), or type with a highlighter (marker). */
  eventStyle: z.preprocess((value) => (value === "rich" ? "volume" : value), z.enum(["minimal", "volume", "marker"])),
  /** Confetti over the window for the big events (raids, large gifts, long resubs); the cards still appear without it. */
  eventConfetti: z.boolean(),
  /** Moderators and the broadcaster: deleted messages stay visible, marked as deleted. */
  showDeletedMessages: z.boolean(),
  /** The message box draws its own caret: it glides while typing and pulses softly. Off: the browser's normal caret. */
  smoothCaret: z.boolean(),
  /** A soft keystroke sound while typing a message. */
  typingSound: z.boolean(),
  typingSoundId: z.enum(TYPING_SOUND_IDS),
  typingVolume: z.number().min(0).max(1),
  /** Typed emote names become emotes only after a space (otherwise as soon as only one emote matches). */
  emoteReplaceOnSpace: z.boolean(),
  /** Emotes in chat load in their largest size (7TV 4x instead of 1x), so enlarged ones stay sharp. */
  emoteHighQuality: z.boolean(),
  /** The same for SideChat, apart from the main chat's. */
  sideChatEmoteHighQuality: z.boolean(),
  /** Moderators: timeout / ban / delete icons next to each message's badges (the card and commands stay). */
  modQuickActions: z.boolean(),
  /** Where those icons show: above the message, clear of its text, or in its row. */
  modActionsPlace: z.enum(["above", "row"]),
  /** Moderators: click a name with Shift to delete the message, Ctrl to time out, Ctrl+Shift to ban (as on kick.com). */
  modShortcuts: z.boolean(),
  /** Minutes a click on a message's timeout icon times the chatter out for. */
  quickTimeoutMinutes: z.number().int().min(1).max(10_080),
  /** Words that highlight a message (case-insensitive, whole words). */
  highlightWords: z.array(z.string().min(1).max(40)).max(50),
  mentionSound: z.boolean(),
  highlightSound: z.boolean(),
  mentionSoundId: z.enum(SOUND_IDS),
  highlightSoundId: z.enum(SOUND_IDS),
  /** 0–1. */
  mentionVolume: z.number().min(0).max(1),
  highlightVolume: z.number().min(0).max(1),
  /** Different people sending the same emote before it starts flying. */
  flyingEmotesThreshold: z.number().int().min(2).max(10),
  /** Emotes 7TV supporters can use in every channel. */
  sevenTvPersonalEmotes: z.boolean(),
  /** Favourite emotes at the start of the quick bar. */
  showFavoriteQuickEmotes: z.boolean(),
  /** Most used emotes in the quick bar, after the favourites. */
  showFrequentQuickEmotes: z.boolean(),
  /** Rows the quick bar wraps into; what doesn't fit is cut off. */
  quickBarRows: z.number().int().min(1).max(4),
  /** How many times Ctrl+click puts a quick emote into the message. */
  ctrlClickRepeat: z.number().int().min(2).max(20),
  /** Rendition height used while audio only is on. */
  audioModeQuality: z.union([z.literal(160), z.literal(360), z.literal(480), z.literal(720)]),
  /** How friends are marked in chat. */
  friendStyle: z.enum(["badge", "highlight", "both", "stars"]),
  /** Messages left before Kick's rate limit, next to the send button. */
  rateIndicator: z.boolean(),
  /** Chat drawn over the video in fullscreen. */
  fullscreenChat: z.boolean(),
  /** Background opacity of the fullscreen chat, 0–1. */
  fullscreenChatOpacity: z.number().min(0).max(1),
  /** Size in px and lines; position as fractions of the free space, so it stays on screen at any resolution. */
  /** Image links in chat (imgur, ctrlv…): shown, blurred until hovered, or left as links. */
  chatImages: z.enum(["show", "blur", "off"]),
  /** Look up the title of linked web pages for the link chips. Off by default: it contacts the linked site, which shows it the viewer's IP address. */
  chatLinkTitles: z.boolean(),
  /** The "Save to SidePicker" box under an image preview starts ticked; the choice made there is remembered. */
  saveToSidePicker: z.boolean(),
  /** The SidePicker button has been clicked once; until then it pulses to be noticed. */
  sidePickerSeen: z.boolean(),
  /** The chat as a card with its own background. Off: the messages sit straight on the app's backdrop, under the video's glow. */
  chatBackground: z.boolean(),
  /** The chat beside the stream is hidden (a button over the video brings it back). */
  chatHidden: z.boolean(),
  /** What a streamer listens to on Spotify, where they have connected it: a pill among the stream tags, a spinning record in the header, or hidden. */
  nowPlayingStyle: z.enum(["pill", "vinyl", "off"]),
  /** SideChat, the streamer's chat window: its layout, text size, the space between messages in px, and what it shows. Kept apart from the normal chat. */
  sideChatLayout: z.enum(["clean", "overview"]),
  /** Text size in px, and the size of emotes in px (their natural size in chat is 28). */
  sideChatTextPx: z.number().int().min(10).max(40),
  sideChatEmotePx: z.number().int().min(14).max(96),
  sideChatGap: z.number().int().min(0).max(14),
  /** Moderation in SideChat: icons on messages, click shortcuts on names, and the length of a quick timeout, apart from the main chat's. */
  sideChatModQuickActions: z.boolean(),
  sideChatModActionsPlace: z.enum(["above", "row"]),
  /** Kinds of mod action (ModActions categories) left out of the chat as notices, SideChat's apart from the main chat's. */
  modActionsHidden: z.array(z.string()),
  sideChatModActionsHidden: z.array(z.string()),
  sideChatModShortcuts: z.boolean(),
  sideChatQuickTimeoutMinutes: z.number().int().min(1).max(10_080),
  /** Badge and timestamp size in px, line height as a multiple of the text size, bold names, and how the time reads. */
  sideChatBadgePx: z.number().int().min(12).max(40),
  sideChatTimePx: z.number().int().min(9).max(24),
  sideChatLineHeight: z.number().min(1).max(2),
  sideChatNameBold: z.boolean(),
  sideChatTime24h: z.boolean(),
  sideChatTimeSeconds: z.boolean(),
  /** The combo counter and the flying emotes, on top of the main window's own switches for them. */
  sideChatCombos: z.boolean(),
  sideChatFlyingEmotes: z.boolean(),
  sideChatTimestamps: z.boolean(),
  sideChatBadges: z.boolean(),
  sideChatMentions: z.boolean(),
  sideChatNotices: z.boolean(),
  /** Channel-points redemptions and Kicks gifts among the messages. */
  sideChatRewards: z.boolean(),
  /** The channel-points balance, its rewards and the Kicks button under the message box. */
  sideChatPointsBar: z.boolean(),
  /** The quick emotes and pinned copypastas above the message box. */
  sideChatQuickBar: z.boolean(),
  /** Linked pictures: shown at once, blurred until hovered, or left out; and whether page titles in links are looked up (that contacts the linked site). */
  sideChatImages: z.enum(["show", "blur", "off"]),
  sideChatLinkTitles: z.boolean(),
  /** The pinned message, and the running poll and prediction, above the messages. */
  sideChatPinned: z.boolean(),
  sideChatPolls: z.boolean(),
  sideChatKicks: z.boolean(),
  sideChatHideBots: z.boolean(),
  /** The bar with time live, viewers, subs and ping above the messages. */
  sideChatStats: z.boolean(),
  sideChatDelay: z.boolean(),
  /** The sound for a mention or a highlighted word. Off by default: the main window already plays it. */
  sideChatSounds: z.boolean(),
  sideChatOnTop: z.boolean(),
  /** The other channels SideChat has open as tabs, after the streamer's own. */
  sideChatTabs: z.array(z.string().regex(/^[a-z0-9-]{1,40}$/)).max(8),
  /** Zoom of the whole app (webview zoom). */
  uiScale: z.number().min(0.5).max(2),
  /** Text size on top of the UI scale (root font-size; spacing stays put). */
  textScale: z.number().min(0.75).max(1.5),
  /** Colours and pictures of the whole app: Kick green, the GTA VI look, the Avengers: Doomsday storm, the night sky, Ghost of Tsushima, or Metro 2039. */
  theme: z.enum(["kick", "gta6", "doomsday", "stargazing", "tsushima", "metro", "sidekick"]),
  /** The loading screen of the GTA VI theme: the poster, the drawn sunset, or the plain Kick one. */
  themeSplash: z.enum(["poster", "sunset", "off"]),
  /** A themed look puts its key art and the release countdown on Home (Doomsday: and its lightning; night sky: the moving sky; Ghost of Tsushima: its key art, falling leaves and ink; Metro 2039: its key art, embers and snow). */
  themeArt: z.boolean(),
  /** A partner's own background of their channel page and its chat. */
  partnerBackgrounds: z.boolean(),
  /** Channels (slugs) where the viewer turned it off. */
  partnerBackgroundsOff: z.array(z.string()),
  /** Leaving a stream keeps it playing in a floating mini player. */
  miniPlayer: z.boolean(),
  /** Watching a Twitch stream with drops counts toward them (a hidden page of twitch.tv, twitch_web.rs). Linux has none. */
  twitchDrops: z.boolean(),
  /** The mini player snaps to a corner of the window; width in px (16:9). */
  /** Shortcuts the user changed (app/hotkeys.ts): the action's id and its keys, null = none. */
  hotkeys: z.record(z.string(), z.string().nullable()),
  miniPlayerLayout: z.object({
    corner: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]),
    width: z.number().min(240).max(960),
  }),
  fullscreenChatLayout: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(200).max(900),
    lines: z.number().int().min(3).max(40),
  }),
});

export type Settings = z.infer<typeof SettingsSchema>;

/**
 * What is read from disk: the settings, and the old on/off switch for the tray, which only carries its "on" over to `closeAction`.
 * The removed ctrlv.cz uploader becomes kappalol.com: a value the schema does not know would reset every setting.
 */
const StoredSchema = SettingsSchema.partial().extend({
  closeToTray: z.boolean().optional(),
  uploaderPreset: z
    .enum(["ctrlv", "kappalol", "custom"])
    .transform((preset) => (preset === "ctrlv" ? "kappalol" : preset))
    .optional(),
});
type Stored = z.infer<typeof StoredSchema>;

export const DEFAULT_OVERLAY_LAYOUT: Settings["fullscreenChatLayout"] = { x: 1, y: 0.85, width: 340, lines: 12 };

export const DEFAULT_MINI_PLAYER_LAYOUT: Settings["miniPlayerLayout"] = { corner: "bottom-right", width: 400 };

export const CHAT_WIDTH_RANGE = { min: 280, max: 560 } as const;
export const DEFAULT_CHAT_WIDTH = 340;
export const SIDE_PANEL_WIDTH_RANGE = { min: 200, max: 480 } as const;
export const CHAT_SHARE_RANGE = { min: 0.2, max: 0.8 } as const;

const DEFAULT_SETTINGS: Settings = {
  language: systemLanguage(),
  closeAction: "ask",
  sidebarExpanded: false,
  sidePanelOpen: true,
  sidePanelWidth: null,
  sidebarPlatform: "all",
  hiddenChannels: [],
  bigPictureAtStart: false,
  caseAnimation: "simple",
  caseVolume: 0.7,
  bigPictureFullscreen: true,
  bigPictureAsk: true,
  bigPictureNowPlaying: "float",
  bigPictureNowPlayingSide: "right",
  bigPictureNowPlayingStyle: "disc",
  bigPictureChat: "captions",
  bigPictureChatSize: "medium",
  bigPictureChatSpacing: "normal",
  bigPictureChatTimestamps: false,
  bigPictureChatKicks: true,
  bigPictureChatDeleted: false,
  bigPictureChatSmooth: true,
  bigPicturePreviewSound: true,
  bigPicturePreviewVolume: 0.2,
  clipPreviewSound: true,
  clipWatchStreamSound: false,
  clipCreateStreamSound: false,
  liveNotifications: true,
  liveNotificationsFor: "all",
  notificationSound: "default",
  updateMode: "auto",
  telemetry: true,
  autoplay: true,
  volume: 0.8,
  muted: false,
  channelVolumes: {},
  quality: "auto",
  lowLatency: true,
  videoEngine: "native",
  ambient: true,
  embedPlayer: false,
  latencyReducer: true,
  latencyAuto: true,
  latencyReserve: 0.5,
  reducerMinRate: 1.05,
  reducerMaxRate: 1.1,
  reducerMinThreshold: 1,
  reducerMaxThreshold: 2,
  featuredLanguage: defaultFeaturedLanguage(),
  browseLanguage: defaultFeaturedLanguage(),
  chatTimestamps: true,
  showLatency: true,
  chatFontSize: "medium",
  chatWidth: DEFAULT_CHAT_WIDTH,
  chatPlace: "auto",
  chatShare: null,
  emotes7tv: true,
  mentionHighlight: true,
  sevenTvCosmetics: true,
  supporterLooks: true,
  preferSevenTv: false,
  countBoxTime: true,
  sidekickBadges: true,
  hiddenOwnSidekickBadges: [],
  uploaderPreset: "kappalol",
  uploaderCustomUrl: "",
  uploaderCustomField: "file",
  uploaderCustomHeader: "",
  uploaderCustomJsonPath: "link",
  quickEmotes: true,
  comboCounter: true,
  flyingEmotes: true,
  emoteReplaceOnSpace: true,
  emoteHighQuality: true,
  sideChatEmoteHighQuality: true,
  smoothCaret: true,
  typingSound: false,
  typingSoundId: "bubble",
  typingVolume: 0.4,
  modQuickActions: true,
  modActionsPlace: "above",
  modShortcuts: true,
  quickTimeoutMinutes: 10,
  emoteSuggestions: "typing",
  enterSelectsSuggestion: true,
  videoFit: "fit",
  audioOn: false,
  audioPreset: "voice",
  audioBass: 0,
  audioTreble: 0,
  audioCompression: 0,
  suggestionKeys: "arrows",
  quickEmoteCount: 10,
  sendOnQuickClick: false,
  smoothMessages: true,
  kicksInChat: true,
  eventStyle: "volume",
  eventConfetti: true,
  showDeletedMessages: false,
  highlightWords: [],
  mentionSound: true,
  highlightSound: true,
  mentionSoundId: "ping",
  highlightSoundId: "chime",
  mentionVolume: 0.6,
  highlightVolume: 0.6,
  flyingEmotesThreshold: 3,
  sevenTvPersonalEmotes: true,
  showFavoriteQuickEmotes: true,
  showFrequentQuickEmotes: true,
  quickBarRows: 1,
  ctrlClickRepeat: 5,
  audioModeQuality: 360,
  friendStyle: "badge",
  rateIndicator: true,
  fullscreenChat: true,
  fullscreenChatOpacity: 0.5,
  fullscreenChatLayout: DEFAULT_OVERLAY_LAYOUT,
  chatImages: "blur",
  chatLinkTitles: false,
  saveToSidePicker: true,
  sidePickerSeen: false,
  chatBackground: false,
  chatHidden: false,
  nowPlayingStyle: "vinyl",
  sideChatLayout: "clean",
  sideChatTextPx: 15,
  sideChatEmotePx: 28,
  sideChatGap: 4,
  sideChatModQuickActions: true,
  sideChatModActionsPlace: "above",
  // Deleted messages already show as deleted in the chat.
  modActionsHidden: ["deleted"],
  sideChatModActionsHidden: ["deleted"],
  sideChatModShortcuts: true,
  sideChatQuickTimeoutMinutes: 10,
  sideChatBadgePx: 16,
  sideChatTimePx: 11,
  sideChatLineHeight: 1.5,
  sideChatNameBold: false,
  sideChatTime24h: true,
  sideChatTimeSeconds: false,
  sideChatCombos: true,
  sideChatFlyingEmotes: true,
  sideChatTimestamps: true,
  sideChatBadges: true,
  sideChatMentions: true,
  sideChatNotices: true,
  sideChatRewards: true,
  sideChatPointsBar: true,
  sideChatQuickBar: true,
  sideChatImages: "blur",
  sideChatLinkTitles: false,
  sideChatPinned: true,
  sideChatPolls: true,
  sideChatKicks: true,
  sideChatHideBots: false,
  sideChatStats: true,
  sideChatDelay: true,
  sideChatSounds: false,
  sideChatOnTop: false,
  sideChatTabs: [],
  uiScale: 1,
  textScale: 1,
  theme: "sidekick",
  themeSplash: "sunset",
  themeArt: true,
  partnerBackgrounds: true,
  partnerBackgroundsOff: [],
  miniPlayer: true,
  twitchDrops: true,
  miniPlayerLayout: DEFAULT_MINI_PLAYER_LAYOUT,
  hotkeys: {},
};

const STORAGE_KEY = "settings";

export const useSettings = create<Settings>(() => DEFAULT_SETTINGS);

/** Puts the given settings back to their defaults. */
export function resetSettings(keys: ReadonlyArray<keyof Settings>): void {
  updateSettings(Object.fromEntries(keys.map((key) => [key, DEFAULT_SETTINGS[key]])) as Partial<Settings>);
}

/** A channel's live-stream sound: its own if locked, else the app's; its panel can be muted on top of either. */
export function useChannelSound(slug: string): { volume: number; muted: boolean; locked: boolean } {
  const own = useSettings((s) => s.channelVolumes[slug]);
  const volume = useSettings((s) => s.volume);
  const muted = useSettings((s) => s.muted);
  const panelMuted = usePanelSound((s) => s.muted.includes(slug));
  const sound = own ? { ...own, locked: true } : { volume, muted, locked: false };
  return panelMuted ? { ...sound, muted: true } : sound;
}

/**
 * Sets a channel's live-stream sound: a locked channel keeps it to itself. With several panels a mute is that channel's alone:
 * unmuting one while the app is muted leaves the others that play silent.
 */
export function setChannelSound(slug: string, sound: { volume?: number; muted?: boolean }): void {
  const s = useSettings.getState();
  const own = s.channelVolumes[slug];
  const { panels, muted: panelsMuted, playing } = usePanelSound.getState();
  const rest = panelsMuted.filter((k) => k !== slug);
  if (own || panels < 2 || sound.muted === undefined) {
    if (sound.muted !== undefined) usePanelSound.setState({ muted: rest });
    if (own) updateSettings({ channelVolumes: { ...s.channelVolumes, [slug]: { ...own, ...sound } } });
    else updateSettings(sound);
    return;
  }
  const silent = s.muted && !sound.muted ? playing.filter((k) => !s.channelVolumes[k] && !rest.includes(k) && k !== slug) : [];
  usePanelSound.setState({ muted: [...rest, ...silent, ...(sound.muted ? [slug] : [])] });
  updateSettings({ ...sound, muted: s.muted && sound.muted });
}

/** Locks a channel's volume where it is now, or unlocks it back to the app's volume. */
export function toggleChannelVolumeLock(slug: string): void {
  const s = useSettings.getState();
  const { [slug]: own, ...rest } = s.channelVolumes;
  updateSettings({ channelVolumes: own ? rest : { ...s.channelVolumes, [slug]: { volume: s.volume, muted: s.muted } } });
}

/** Settings that the native layer must know about. */
function syncNative(settings: Settings): void {
  void call("set_close_action", { action: settings.closeAction }).catch(() => undefined);
}

/** Whether settings were saved by an earlier run: false on a fresh install. */
export let hadStoredSettings = false;

export async function loadSettings(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, StoredSchema).catch(() => undefined);
  hadStoredSettings = stored !== undefined;
  applyStored(stored ?? {});
  followPersisted(STORAGE_KEY, StoredSchema, applyStored);
}

function applyStored(stored: Stored): void {
  // Drop keys whose stored value failed validation (partial() keeps them undefined).
  const { closeToTray, ...valid } = Object.fromEntries(Object.entries(stored).filter(([, value]) => value !== undefined)) as Stored;
  // Someone who had the tray switched on keeps it; everyone else is asked.
  if (valid.closeAction === undefined && closeToTray === true) valid.closeAction = "tray";
  // Settings saved before the theme was one of them: that app wore the default of its time. New installs start in SIDEKICK.
  if (hadStoredSettings && valid.theme === undefined) valid.theme = "gta6";
  // Whoever tuned the thresholds before the automatic target existed keeps their numbers.
  const { reducerMinThreshold: min, reducerMaxThreshold: max } = { ...DEFAULT_SETTINGS, ...valid };
  if (valid.latencyAuto === undefined && (min !== DEFAULT_SETTINGS.reducerMinThreshold || max !== DEFAULT_SETTINGS.reducerMaxThreshold)) {
    valid.latencyAuto = false;
  }
  const settings = { ...DEFAULT_SETTINGS, ...valid };
  useSettings.setState(settings, true);
  syncNative(settings);
}

/** Coalesces bursts (e.g. dragging the volume slider) into one write. */
const PERSIST_DEBOUNCE_MS = 300;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

/** Saves the settings to disk at once, for when the app is about to quit. */
export async function saveSettingsNow(): Promise<void> {
  clearTimeout(persistTimer);
  await writePersisted(STORAGE_KEY, useSettings.getState());
  await flushPersisted();
}

export function updateSettings(patch: Partial<Settings>): void {
  useSettings.setState(patch);
  const settings = useSettings.getState();
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => void writePersisted(STORAGE_KEY, useSettings.getState()), PERSIST_DEBOUNCE_MS);
  if ("closeAction" in patch) syncNative(settings);
}
