import { describe, expect, it } from "vitest";
import { resetSettings, updateSettings, useSettings } from "@/features/settings/settings";
import {
  rem,
  SIDECHAT_BADGE_RANGE,
  SIDECHAT_LINE_RANGE,
  SIDECHAT_LOOK_KEYS,
  SIDECHAT_TEXT_PRESETS,
  SIDECHAT_TEXT_RANGE,
  SIDECHAT_TIME_RANGE,
  viewOf,
} from "./sideChatView";

describe("SideChat view", () => {
  it("gives sizes as rem, so the app's text scale applies", () => {
    expect(rem(16)).toBe("1rem");
    expect(rem(24)).toBe("1.5rem");
  });

  it("keeps every preset inside what the slider allows", () => {
    for (const preset of SIDECHAT_TEXT_PRESETS) {
      expect(preset.px).toBeGreaterThanOrEqual(SIDECHAT_TEXT_RANGE.min);
      expect(preset.px).toBeLessThanOrEqual(SIDECHAT_TEXT_RANGE.max);
    }
  });

  it("starts every size inside the range its slider allows", () => {
    resetSettings(SIDECHAT_LOOK_KEYS);
    const s = useSettings.getState();
    expect(s.sideChatBadgePx).toBeGreaterThanOrEqual(SIDECHAT_BADGE_RANGE.min);
    expect(s.sideChatBadgePx).toBeLessThanOrEqual(SIDECHAT_BADGE_RANGE.max);
    expect(s.sideChatTimePx).toBeGreaterThanOrEqual(SIDECHAT_TIME_RANGE.min);
    expect(s.sideChatTimePx).toBeLessThanOrEqual(SIDECHAT_TIME_RANGE.max);
    expect(s.sideChatLineHeight).toBeGreaterThanOrEqual(SIDECHAT_LINE_RANGE.min);
    expect(s.sideChatLineHeight).toBeLessThanOrEqual(SIDECHAT_LINE_RANGE.max);
  });

  it("puts the look back to the defaults and leaves what is shown alone", () => {
    updateSettings({
      sideChatBadgePx: 30,
      sideChatTimePx: 20,
      sideChatLineHeight: 1.9,
      sideChatNameBold: true,
      sideChatTime24h: false,
      sideChatTimestamps: false,
    });
    resetSettings(SIDECHAT_LOOK_KEYS);
    const s = useSettings.getState();
    expect([s.sideChatBadgePx, s.sideChatTimePx, s.sideChatLineHeight, s.sideChatNameBold, s.sideChatTime24h]).toEqual([
      16,
      11,
      1.5,
      false,
      true,
    ]);
    expect(s.sideChatTimestamps).toBe(false);
    updateSettings({ sideChatTimestamps: true });
  });

  it("takes the text size and the switches from the settings", () => {
    const view = viewOf({
      sideChatTextPx: 18,
      sideChatTimestamps: false,
      sideChatBadges: true,
      sideChatMentions: false,
      sideChatNotices: true,
      sideChatRewards: false,
      sideChatKicks: true,
      sideChatHideBots: true,
      sideChatSounds: false,
      sideChatCombos: false,
      sideChatFlyingEmotes: true,
    });
    expect(view).toEqual({
      fontSize: "1.125rem",
      timestamps: false,
      badges: true,
      mentions: false,
      notices: true,
      rewards: false,
      kicks: true,
      hideBots: true,
      sounds: false,
      combos: false,
      flyingEmotes: true,
    });
  });
});
