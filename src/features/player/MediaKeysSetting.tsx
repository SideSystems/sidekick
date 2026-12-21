import { Keyboard, KeyboardOff } from "lucide-react";
import type { IconType } from "@/components/IconType";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { t } from "@/i18n";

interface Status {
  /** What the running browser uses. */
  active: boolean;
  /** What the next start will use. */
  saved: boolean;
}

const OPTIONS: Array<{ value: boolean; label: string; icon: IconType }> = [
  { value: true, label: "On", icon: Keyboard },
  { value: false, label: "Off", icon: KeyboardOff },
];

/**
 * Windows WebView2 hardware media key handling (Windows SMTC). Turned off, Chromium passes
 * `--disable-features=...,HardwareMediaKeyHandling`, so hardware Play/Pause keys stay with Spotify
 * or other music players instead of pausing/resuming streams in SideKick. Applies after a restart.
 */
export function MediaKeysSetting() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    if (platform !== "windows") return;
    void call<Status>("media_keys_status").then(setStatus, () => undefined);
  }, []);

  if (platform !== "windows" || !status) return null;
  const pending = status.saved !== status.active;

  const choose = (enabled: boolean) => {
    void call("media_keys_set", { enabled }).then(
      () => setStatus({ ...status, saved: enabled }),
      () => undefined,
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex min-w-0 flex-col gap-0.5">
          {t("Media keys")}
          <span className="text-2xs text-fog">
            {t("Allow hardware Play/Pause keys to control streams. Turn off so media keys keep controlling Spotify or other music apps.")}
          </span>
        </span>
        <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={t("Media keys")}>
          {OPTIONS.map((option) => (
            <button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={status.saved === option.value}
              onClick={() => choose(option.value)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                status.saved === option.value ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
              )}
            >
              <option.icon size={13} aria-hidden />
              {t(option.label)}
            </button>
          ))}
        </div>
      </div>
      {pending && (
        <div className="flex items-center justify-between gap-4 rounded-lg bg-ink px-3 py-2 text-xs text-fog">
          {status.saved ? t("Restart the app to enable media keys.") : t("Restart the app to disable media keys.")}
          <Button size="sm" variant="primary" onClick={() => void call("app_restart")}>
            {t("Restart now")}
          </Button>
        </div>
      )}
    </div>
  );
}
