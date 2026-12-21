import { t } from "@/i18n";
import { updateSettings, useSettings } from "./settings";

/** How much is kept buffered on top of what the stream needs: closer to live, or safer against stalls. */
export function LatencyReserveSetting() {
  const value = useSettings((s) => s.latencyReserve);
  return (
    <label className="flex flex-col gap-1.5 text-mist">
      <span className="flex items-center justify-between">
        {t("Reserve against stalls")}
        <span className="font-mono text-xs text-paper tabular">{value.toFixed(1)} s</span>
      </span>
      <input
        type="range"
        min={0.1}
        max={3}
        step={0.1}
        value={value}
        onChange={(e) => updateSettings({ latencyReserve: Number(e.target.value) })}
        className="w-full accent-signal"
        aria-label={t("Reserve against stalls")}
      />
      <span className="flex justify-between text-2xs text-fog">
        <span>{t("Closer to live")}</span>
        <span>{t("Smoother")}</span>
      </span>
    </label>
  );
}
