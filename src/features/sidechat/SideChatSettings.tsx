import { useEffect, useId, useRef, useState } from "react";
import { KEY_BASE, KEY_NEUTRAL, KEY_ON } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { resetSettings, updateSettings, useSettings, type Settings } from "@/features/settings/settings";
import { getStartWithSideChatOnly, setStartWithSideChatOnly } from "./sidechat";
import {
  SIDECHAT_BADGE_RANGE,
  SIDECHAT_EMOTE_RANGE,
  SIDECHAT_LINE_RANGE,
  SIDECHAT_LOOK_KEYS,
  SIDECHAT_TEXT_PRESETS,
  SIDECHAT_TEXT_RANGE,
  SIDECHAT_TIME_RANGE,
} from "./sideChatView";
import { ModActionPicker } from "@/features/chat/ModActionRow";
import { t } from "@/i18n";

type Flag =
  | "sideChatTimestamps"
  | "sideChatBadges"
  | "sideChatMentions"
  | "sideChatNotices"
  | "sideChatRewards"
  | "sideChatKicks"
  | "sideChatPointsBar"
  | "sideChatQuickBar"
  | "sideChatLinkTitles"
  | "sideChatPinned"
  | "sideChatPolls"
  | "sideChatHideBots"
  | "sideChatSounds"
  | "sideChatCombos"
  | "sideChatFlyingEmotes"
  | "sideChatStats"
  | "sideChatDelay";

const FLAGS: ReadonlyArray<{ key: Flag; label: string }> = [
  { key: "sideChatTimestamps", label: "Timestamps" },
  { key: "sideChatBadges", label: "Badges" },
  {
    key: "sideChatMentions",
    get label() {
      return t("Highlight messages that mention you");
    },
  },
  {
    key: "sideChatNotices",
    get label() {
      return t("Sub and gift notices");
    },
  },
  {
    key: "sideChatRewards",
    get label() {
      return t("Reward redemptions in chat");
    },
  },
  {
    key: "sideChatKicks",
    get label() {
      return t("Kicks gifts in chat");
    },
  },
  {
    key: "sideChatQuickBar",
    get label() {
      return t("Quick emotes above the message box");
    },
  },
  {
    key: "sideChatPointsBar",
    get label() {
      return t("Rewards and Kicks under the message box");
    },
  },
  {
    key: "sideChatLinkTitles",
    get label() {
      return t("Page titles in links (contacts the linked site)");
    },
  },
  {
    key: "sideChatPinned",
    get label() {
      return t("Pinned message");
    },
  },
  {
    key: "sideChatPolls",
    get label() {
      return t("Polls and predictions");
    },
  },
  {
    key: "sideChatHideBots",
    get label() {
      return t("Hide bot messages");
    },
  },
  {
    key: "sideChatCombos",
    get label() {
      return t("Emote combo counter");
    },
  },
  {
    key: "sideChatFlyingEmotes",
    get label() {
      return t("Flying emotes");
    },
  },
  {
    key: "sideChatSounds",
    get label() {
      return t("Sound for mentions and highlighted words");
    },
  },
];

const IMAGE_MODES: ReadonlyArray<{ id: Settings["sideChatImages"]; label: string }> = [
  { id: "show", label: "Show" },
  { id: "blur", label: "Blurred" },
  { id: "off", label: "Off" },
];

const LAYOUTS: ReadonlyArray<{ id: Settings["sideChatLayout"]; label: string }> = [
  { id: "clean", label: "Clean" },
  { id: "overview", label: "Overview" },
];

const TIMEOUT_PRESETS = [
  { minutes: 1, label: "1m" },
  { minutes: 5, label: "5m" },
  { minutes: 10, label: "10m" },
  { minutes: 30, label: "30m" },
  { minutes: 60, label: "1h" },
  { minutes: 1_440, label: "1d" },
] as const;

/** Every setting under "Moderation" in the panel: what its reset puts back. */
const SIDECHAT_MOD_KEYS = [
  "sideChatModQuickActions",
  "sideChatModActionsPlace",
  "sideChatModShortcuts",
  "sideChatQuickTimeoutMinutes",
  "sideChatModActionsHidden",
] as const satisfies ReadonlyArray<keyof Settings>;

/** How SideChat looks: a popover under the gear. Its choices belong to SideChat alone. */
export function SideChatSettings({
  onClose,
  anchor,
  focus,
}: {
  onClose(): void;
  anchor: React.RefObject<HTMLElement | null>;
  /** A section to scroll to when the panel opens (the moderator menu's "Moderation settings"). */
  focus?: "moderation";
}) {
  const s = useSettings();
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [only, setOnly] = useState(false);
  const moderationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    void getStartWithSideChatOnly().then(setOnly);
  }, []);
  useEffect(() => {
    if (focus === "moderation") moderationRef.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        anchor.current?.focus();
      }
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor.current?.contains(target)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose, anchor]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t("Display settings")}
      className="absolute top-11 right-2.5 z-20 max-h-[calc(100%-3.5rem)] w-[min(20rem,calc(100%-1.25rem))] overflow-y-auto rounded-xl bg-graphite p-4 shadow-[var(--shadow-pop)] ring-1 ring-seam-strong"
    >
      <Section title={t("Look")} action={<ResetKey onClick={() => resetSettings(SIDECHAT_LOOK_KEYS)} />}>
        <Group label={t("Layout")}>
          {LAYOUTS.map((layout) => (
            <Key key={layout.id} on={s.sideChatLayout === layout.id} grow onClick={() => updateSettings({ sideChatLayout: layout.id })}>
              {t(layout.label)}
            </Key>
          ))}
        </Group>
        <Group label={t("Text size")}>
          {SIDECHAT_TEXT_PRESETS.map((preset) => (
            <Key key={preset.label} on={s.sideChatTextPx === preset.px} grow onClick={() => updateSettings({ sideChatTextPx: preset.px })}>
              {t(preset.label)}
            </Key>
          ))}
        </Group>
      </Section>
      <Section title={t("Sizes")}>
        <Slider
          id={`${id}-text`}
          label={t("Text")}
          unit="px"
          value={s.sideChatTextPx}
          {...SIDECHAT_TEXT_RANGE}
          onChange={(px) => updateSettings({ sideChatTextPx: px })}
        />
        <Slider
          id={`${id}-emote`}
          label={t("Emotes")}
          unit="px"
          value={s.sideChatEmotePx}
          {...SIDECHAT_EMOTE_RANGE}
          onChange={(px) => updateSettings({ sideChatEmotePx: px })}
        />
        <Switch
          id={`${id}-emote-hq`}
          label={t("Sharp emotes")}
          checked={s.sideChatEmoteHighQuality}
          onChange={(on) => updateSettings({ sideChatEmoteHighQuality: on })}
        />
        <Slider
          id={`${id}-badge`}
          label={t("Badges")}
          unit="px"
          value={s.sideChatBadgePx}
          {...SIDECHAT_BADGE_RANGE}
          onChange={(px) => updateSettings({ sideChatBadgePx: px })}
        />
        <Slider
          id={`${id}-time`}
          label={t("Timestamps")}
          unit="px"
          value={s.sideChatTimePx}
          {...SIDECHAT_TIME_RANGE}
          onChange={(px) => updateSettings({ sideChatTimePx: px })}
        />
      </Section>
      <Section title={t("Spacing")}>
        <Slider
          id={`${id}-leading`}
          label={t("Line height")}
          unit="×"
          value={s.sideChatLineHeight}
          {...SIDECHAT_LINE_RANGE}
          onChange={(value) => updateSettings({ sideChatLineHeight: Math.round(value * 100) / 100 })}
        />
        <Slider
          id={`${id}-gap`}
          label={t("Space between messages")}
          unit="px"
          value={s.sideChatGap}
          min={0}
          max={14}
          onChange={(px) => updateSettings({ sideChatGap: px })}
        />
      </Section>
      <Section title={t("Names and time")}>
        <Switch
          id={`${id}-bold`}
          label={t("Bold names")}
          checked={s.sideChatNameBold}
          onChange={(on) => updateSettings({ sideChatNameBold: on })}
        />
        <Switch
          id={`${id}-24h`}
          label={t("24-hour clock")}
          checked={s.sideChatTime24h}
          onChange={(on) => updateSettings({ sideChatTime24h: on })}
        />
        <Switch
          id={`${id}-seconds`}
          label={t("Seconds in the time")}
          checked={s.sideChatTimeSeconds}
          onChange={(on) => updateSettings({ sideChatTimeSeconds: on })}
        />
      </Section>
      <Section title={t("Show in chat")}>
        <Group label={t("Pictures in chat")}>
          {IMAGE_MODES.map((mode) => (
            <Key key={mode.id} on={s.sideChatImages === mode.id} grow onClick={() => updateSettings({ sideChatImages: mode.id })}>
              {t(mode.label)}
            </Key>
          ))}
        </Group>
        {FLAGS.map((flag) => (
          <Switch
            key={flag.key}
            id={`${id}-${flag.key}`}
            label={t(flag.label)}
            checked={s[flag.key]}
            onChange={(on) => updateSettings({ [flag.key]: on })}
          />
        ))}
      </Section>
      <Section
        title={t("Moderation")}
        sectionRef={moderationRef}
        action={<ResetKey title={t("Put the moderation choices back to how they came")} onClick={() => resetSettings(SIDECHAT_MOD_KEYS)} />}
      >
        <Switch
          id={`${id}-modicons`}
          label={t("Quick actions on messages")}
          checked={s.sideChatModQuickActions}
          onChange={(on) => updateSettings({ sideChatModQuickActions: on })}
        />
        {s.sideChatModQuickActions && (
          <Group label={t("Position of quick actions")}>
            <Key on={s.sideChatModActionsPlace === "above"} grow onClick={() => updateSettings({ sideChatModActionsPlace: "above" })}>
              {t("Above the message")}
            </Key>
            <Key on={s.sideChatModActionsPlace === "row"} grow onClick={() => updateSettings({ sideChatModActionsPlace: "row" })}>
              {t("In the message row")}
            </Key>
          </Group>
        )}
        <Switch
          id={`${id}-modkeys`}
          label={t("Mod shortcuts on names")}
          checked={s.sideChatModShortcuts}
          onChange={(on) => updateSettings({ sideChatModShortcuts: on })}
        />
        <div className="mb-4">
          <p className="mb-2 text-xs text-fog">{t("Mod actions in chat")}</p>
          <ModActionPicker
            hidden={s.sideChatModActionsHidden}
            onChange={(hidden) => updateSettings({ sideChatModActionsHidden: hidden })}
          />
        </div>
        <p className="mb-2 text-2xs leading-relaxed text-fog">
          {t(
            "Icons to pin, time out, ban and delete show when you hover a message. Click a name with Shift to delete the message, Ctrl to time out, Ctrl+Shift to ban.",
          )}
        </p>
        <Group label={t("Quick timeout length")}>
          {TIMEOUT_PRESETS.map((preset) => (
            <Key
              key={preset.minutes}
              on={s.sideChatQuickTimeoutMinutes === preset.minutes}
              grow
              onClick={() => updateSettings({ sideChatQuickTimeoutMinutes: preset.minutes })}
            >
              {t(preset.label)}
            </Key>
          ))}
        </Group>
        <p className="mb-2 text-2xs leading-relaxed text-fog">
          {t("What the timeout icon, Ctrl+click on a name and /timeout without a length do.")}
        </p>
        <p className="mb-1 text-xs text-fog">{t("Commands for the message box (they never reach chat):")}</p>
        <ul className="mb-2 flex flex-col gap-1 font-mono text-2xs text-mist">
          <li>{t("/timeout user [10m] [reason]")}</li>
          <li>{t("/ban user [reason]")}</li>
          <li>{t("/unban user · /untimeout user")}</li>
          <li>{t("/delete user · /clear")}</li>
          <li>{t("/poll · /prediction")}</li>
        </ul>
      </Section>
      <Section title={t("Window")} last>
        <Switch
          id={`${id}-only`}
          label={t("Start SideKick with only SideChat")}
          checked={only}
          onChange={(on) => {
            setOnly(on);
            void setStartWithSideChatOnly(on).catch(() => setOnly(!on));
          }}
        />
        <Switch
          id={`${id}-stats`}
          label={t("Show the bar with the numbers")}
          checked={s.sideChatStats}
          onChange={(on) => updateSettings({ sideChatStats: on })}
        />
        <Switch
          id={`${id}-delay`}
          label={t("Ping and message time in that bar")}
          checked={s.sideChatDelay}
          disabled={!s.sideChatStats}
          onChange={(on) => updateSettings({ sideChatDelay: on })}
        />
      </Section>
    </div>
  );
}

/** A titled block of the panel, set off from the one above. */
function Section({
  title,
  action,
  last = false,
  sectionRef,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  last?: boolean;
  sectionRef?: React.Ref<HTMLElement>;
  children: React.ReactNode;
}) {
  return (
    <section ref={sectionRef} className={cn(!last && "mb-3 border-b border-seam pb-1")}>
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-[0.6875rem] font-semibold tracking-wider text-mist uppercase">{t(title)}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ResetKey({ onClick, title = t("Put the look back to how it came") }: { onClick(): void; title?: string }) {
  return (
    <button type="button" onClick={onClick} title={title} className={cn("h-7 rounded-lg px-2 text-xs font-medium", KEY_BASE, KEY_NEUTRAL)}>
      {t("Reset to defaults")}
    </button>
  );
}

function Slider({
  id,
  label,
  unit,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange(value: number): void;
}) {
  return (
    <div className="mb-3">
      <label htmlFor={id} className="mb-1.5 flex items-center justify-between text-xs text-fog">
        {t(label)}
        <output className="font-mono text-paper">
          {value} {unit}
        </output>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-signal"
      />
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <p className="mb-2 text-xs text-fog">{t(label)}</p>
      <div className="flex gap-1.5">{children}</div>
    </div>
  );
}

function Key({ on, grow = false, onClick, children }: { on: boolean; grow?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("h-8 min-w-9 rounded-lg px-1.5 text-[0.8125rem] font-medium", KEY_BASE, on ? KEY_ON : KEY_NEUTRAL, grow && "flex-1")}
    >
      {children}
    </button>
  );
}

function Switch({
  id,
  label,
  checked,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(on: boolean): void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn("flex min-h-[34px] items-center gap-2.5 text-[0.8125rem] text-paper", disabled ? "opacity-45" : "cursor-pointer")}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="size-[15px] accent-signal"
      />
      {t(label)}
    </label>
  );
}
