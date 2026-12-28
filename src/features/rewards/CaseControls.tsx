import { updateSettings, useSettings } from "@/features/settings/settings";
import { setSoundsMuted } from "./caseSounds";
import { t } from "@/i18n";

/** The volume of case and box sounds (Settings → Daily case). Moving it also un-mutes. */
export function CaseVolume({ muted, onUnmute }: { muted: boolean; onUnmute(): void }) {
  const volume = useSettings((s) => s.caseVolume);
  return (
    <label
      className="flex h-10 items-center gap-3 rounded-full bg-black/40 px-4 text-xs text-mist backdrop-blur-md"
      title={t("Sound volume")}
    >
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(volume * 100)}
        onChange={(e) => {
          updateSettings({ caseVolume: Number(e.target.value) / 100 });
          if (muted) {
            setSoundsMuted(false);
            onUnmute();
          }
        }}
        aria-label={t("Sound volume")}
        className="w-28 accent-[var(--color-signal)]"
      />
      <span className="w-8 text-right tabular">{Math.round(volume * 100)}%</span>
    </label>
  );
}

/**
 * In the corner of the daily case, both animations: the volume of its sounds and the switch to the other
 * animation, the simple reel for a slower computer or the 3D drum.
 */
export function CaseControls({ animation, muted, onUnmute }: { animation: "drum" | "simple"; muted: boolean; onUnmute(): void }) {
  const other = animation === "drum" ? "simple" : "drum";
  return (
    <>
      <CaseVolume muted={muted} onUnmute={onUnmute} />
      <button
        type="button"
        data-drum-control="1"
        onClick={() => updateSettings({ caseAnimation: other })}
        title={other === "simple" ? t("Use the simple reel instead (lighter on slower computers)") : t("Use the 3D drum")}
        className="h-10 rounded-full bg-black/40 px-4 text-xs font-semibold text-mist backdrop-blur-md transition-colors hover:bg-white/15 hover:text-paper"
      >
        {other === "simple" ? t("Simple animation") : t("3D animation")}
      </button>
    </>
  );
}
