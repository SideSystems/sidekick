import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { openSettings } from "@/app/ui";
import { updateSettings, useSettings, type Settings as SettingsShape } from "@/features/settings/settings";
import { bigPictureActive } from "./bigPicture";
import { t } from "@/i18n";

type ChoiceKey = "bigPictureChat" | "bigPictureChatSize" | "bigPictureChatSpacing";
type ToggleKey = "bigPictureChatTimestamps" | "bigPictureChatSmooth" | "bigPictureChatKicks" | "bigPictureChatDeleted";

const STYLES: Array<{ value: SettingsShape["bigPictureChat"]; label: string }> = [
  { value: "captions", label: "Captions" },
  { value: "detail", label: "Detail" },
];
const SIZES: Array<{ value: SettingsShape["bigPictureChatSize"]; label: string }> = [
  { value: "compact", label: "Compact" },
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];
const SPACINGS: Array<{ value: SettingsShape["bigPictureChatSpacing"]; label: string }> = [
  { value: "tight", label: "Tight" },
  { value: "normal", label: "Normal" },
  { value: "loose", label: "Airy" },
];
const TOGGLES: Array<{ key: ToggleKey; label: string }> = [
  { key: "bigPictureChatTimestamps", label: "Timestamps" },
  {
    key: "bigPictureChatSmooth",
    get label() {
      return t("Smooth messages");
    },
  },
  {
    key: "bigPictureChatKicks",
    get label() {
      return t("Kicks gifts");
    },
  },
  {
    key: "bigPictureChatDeleted",
    get label() {
      return t("Deleted messages");
    },
  },
];

function Choice<K extends ChoiceKey>({
  setting,
  label,
  options,
}: {
  setting: K;
  label: string;
  options: Array<{ value: SettingsShape[K]; label: string }>;
}) {
  const current = useSettings((s) => s[setting]);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-fog">{t(label)}</span>
      <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-2xl bg-black/30 p-1">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={current === option.value}
            onClick={() => updateSettings({ [setting]: option.value })}
            className={cn(
              "flex-auto rounded-xl px-3 py-2 text-base font-semibold whitespace-nowrap transition-colors",
              current === option.value ? "bg-signal text-signal-ink" : "text-mist hover:text-paper",
            )}
          >
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Switch({ setting, label }: { setting: ToggleKey; label: string }) {
  const on = useSettings((s) => s[setting]);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => updateSettings({ [setting]: !on })}
      className="flex items-center justify-between gap-4 rounded-xl px-3 py-2.5 text-base text-mist hover:bg-white/10 hover:text-paper"
    >
      {t(label)}
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", on ? "bg-signal" : "bg-seam-strong")}>
        <span
          className={cn(
            "absolute top-[3px] left-[3px] size-[18px] rounded-full transition-transform",
            on ? "translate-x-5 bg-signal-ink" : "bg-mist",
          )}
        />
      </span>
    </button>
  );
}

/** Big Picture chat: the gear under the box opens these few choices over the chat, so a change shows at once. */
export function ChatQuickSettings() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !bigPictureActive()) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      rootRef.current?.querySelector<HTMLElement>("button")?.focus();
    };
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={t("Chat settings")}
        aria-expanded={open}
        title={t("Chat settings")}
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-xl hover:text-paper",
          KEY_BASE,
          KEY_NEUTRAL,
          open ? "text-signal" : "text-mist",
        )}
      >
        <Settings className="size-5" />
      </button>
      {open && (
        <div
          data-player-popout
          data-escape-layer
          aria-label={t("Chat settings")}
          className="absolute right-0 bottom-14 w-[30rem] max-w-[90vw]"
        >
          <div className="flex flex-col gap-4 p-6">
            <h3 className="text-2xl font-bold text-paper">{t("Chat")}</h3>
            <Choice setting="bigPictureChatSize" label={t("Text size")} options={SIZES} />
            <Choice setting="bigPictureChatSpacing" label={t("Space between messages")} options={SPACINGS} />
            <Choice setting="bigPictureChat" label={t("Style")} options={STYLES} />
            <div className="flex flex-col">
              {TOGGLES.map((toggle) => (
                <Switch key={toggle.key} setting={toggle.key} label={t(toggle.label)} />
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openSettings("big-picture-chat");
              }}
              className="self-start rounded-xl px-3 py-2 text-sm font-semibold text-fog hover:bg-white/10 hover:text-paper"
            >
              {t("All Big Picture settings")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
