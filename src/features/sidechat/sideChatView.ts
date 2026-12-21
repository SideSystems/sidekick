import type { Settings } from "@/features/settings/settings";

/** Text sizes to pick with one click; the slider takes any size in between. */
export const SIDECHAT_TEXT_PRESETS = [
  { label: "S", px: 12 },
  { label: "M", px: 13 },
  { label: "L", px: 15 },
  { label: "XL", px: 18 },
  { label: "2XL", px: 24 },
  { label: "3XL", px: 32 },
] as const;

export const SIDECHAT_TEXT_RANGE = { min: 10, max: 40 } as const;
export const SIDECHAT_EMOTE_RANGE = { min: 14, max: 96 } as const;

export const SIDECHAT_BADGE_RANGE = { min: 12, max: 40 } as const;
export const SIDECHAT_TIME_RANGE = { min: 9, max: 24 } as const;
export const SIDECHAT_LINE_RANGE = { min: 1, max: 2, step: 0.05 } as const;

/** Every setting under "Look" in the panel: what "Reset to defaults" puts back. The switches for what is shown stay as they are. */
export const SIDECHAT_LOOK_KEYS = [
  "sideChatLayout",
  "sideChatTextPx",
  "sideChatEmotePx",
  "sideChatEmoteHighQuality",
  "sideChatBadgePx",
  "sideChatTimePx",
  "sideChatLineHeight",
  "sideChatGap",
  "sideChatNameBold",
  "sideChatTime24h",
  "sideChatTimeSeconds",
] as const satisfies ReadonlyArray<keyof Settings>;

/** px as rem, so the app's own text scale still applies. */
export const rem = (px: number): string => `${px / 16}rem`;

/** What the chat list shows and how, taken from the settings. */
export interface ChatListView {
  fontSize: string;
  timestamps: boolean;
  badges: boolean;
  mentions: boolean;
  notices: boolean;
  rewards: boolean;
  kicks: boolean;
  hideBots: boolean;
  sounds: boolean;
  combos: boolean;
  flyingEmotes: boolean;
}

export function viewOf(
  s: Pick<
    Settings,
    | "sideChatTextPx"
    | "sideChatTimestamps"
    | "sideChatBadges"
    | "sideChatMentions"
    | "sideChatNotices"
    | "sideChatRewards"
    | "sideChatKicks"
    | "sideChatHideBots"
    | "sideChatSounds"
    | "sideChatCombos"
    | "sideChatFlyingEmotes"
  >,
): ChatListView {
  return {
    fontSize: rem(s.sideChatTextPx),
    timestamps: s.sideChatTimestamps,
    badges: s.sideChatBadges,
    mentions: s.sideChatMentions,
    notices: s.sideChatNotices,
    rewards: s.sideChatRewards,
    kicks: s.sideChatKicks,
    hideBots: s.sideChatHideBots,
    sounds: s.sideChatSounds,
    combos: s.sideChatCombos,
    flyingEmotes: s.sideChatFlyingEmotes,
  };
}
