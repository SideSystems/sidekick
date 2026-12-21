import { Zap, ZapOff } from "lucide-react";
import type { IconType } from "@/components/IconType";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";

interface Status {
  /** What the running browser uses. */
  active: boolean;
  /** What the next start will use. */
  saved: boolean;
}

/** Fired after the choice is saved, so the decoding switch below it picks up that it is now locked (or free again). */
export const ACCELERATION_CHANGED = "gpu-acceleration-changed";

const OPTIONS: Array<{ value: boolean; label: string; icon: IconType }> = [
  { value: true, label: "On", icon: Zap },
  { value: false, label: "Off", icon: ZapOff },
];

/**
 * Graphics acceleration for the whole app. Off, everything is drawn on the CPU, which can cure glitches and crashes on
 * some graphics drivers, and video decoding is forced onto the CPU too. The browser's flags are fixed when it starts,
 * so the choice is saved natively and applies after a restart.
 */
export function GpuAccelerationSetting() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    void call<Status>("gpu_acceleration_status").then(setStatus, () => undefined);
  }, []);

  if (!status) return null;
  const pending = status.saved !== status.active;

  const choose = (enabled: boolean) => {
    void call("gpu_acceleration_set", { enabled }).then(
      () => {
        setStatus({ ...status, saved: enabled });
        window.dispatchEvent(new Event(ACCELERATION_CHANGED));
      },
      () => undefined,
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex min-w-0 flex-col gap-0.5">
          {t("Graphics acceleration")}
          <span className="text-2xs text-fog">
            {t(
              "Turn it off if the video is black, or the app glitches or crashes on your graphics card. Video decoding then runs on the CPU too.",
            )}
          </span>
        </span>
        <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={t("Graphics acceleration")}>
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
          {t("Restart the app to turn graphics acceleration")} {status.saved ? t("on") : t("off")}.
          <Button size="sm" variant="primary" onClick={() => void call("app_restart")}>
            {t("Restart now")}
          </Button>
        </div>
      )}
    </div>
  );
}
