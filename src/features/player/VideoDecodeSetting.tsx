import { Cpu, Gpu } from "lucide-react";
import type { IconType } from "@/components/IconType";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { ACCELERATION_CHANGED } from "./GpuAccelerationSetting";
import { t } from "@/i18n";

type Mode = "hardware" | "software";
interface Status {
  /** What the running browser uses. */
  active: Mode;
  /** What the next start will use. */
  saved: Mode;
  /** Graphics acceleration is off for the next start, which decodes on the CPU whatever is picked here. */
  locked: boolean;
}

const OPTIONS: Array<{ value: Mode; label: string; icon: IconType }> = [
  { value: "hardware", label: "GPU", icon: Gpu },
  { value: "software", label: "CPU", icon: Cpu },
];

/**
 * Where video is decoded. The browser's flags are fixed when it starts, so the
 * choice is saved natively and applies after a restart.
 */
export function VideoDecodeSetting() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    const load = () => void call<Status>("video_decode_status").then(setStatus, () => undefined);
    load();
    window.addEventListener(ACCELERATION_CHANGED, load);
    return () => window.removeEventListener(ACCELERATION_CHANGED, load);
  }, []);

  if (!status) return null;
  const pending = status.saved !== status.active;

  const choose = (mode: Mode) => {
    void call("video_decode_set", { mode }).then(
      () => setStatus({ ...status, saved: mode }),
      () => undefined,
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex min-w-0 flex-col gap-0.5">
          {t("Video decoding")}
          <span className="text-2xs text-fog">
            {status.locked
              ? t("Locked to CPU while graphics acceleration is off. Your choice comes back when it is on again.")
              : t("GPU is lightest. Switch to CPU if streams stutter while a game is running.")}
          </span>
        </span>
        <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={t("Video decoding")}>
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={status.saved === option.value}
              disabled={status.locked}
              onClick={() => choose(option.value)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                status.saved === option.value ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
                status.locked && "cursor-not-allowed opacity-50 hover:text-fog",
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
          {t("Restart the app to switch to")} {status.saved === "hardware" ? t("GPU") : t("CPU")} {t("decoding.")}
          <Button size="sm" variant="primary" onClick={() => void call("app_restart")}>
            {t("Restart now")}
          </Button>
        </div>
      )}
    </div>
  );
}
