import { updateSettings, useSettings } from "@/features/settings/settings";
import { VolumeX } from "lucide-react";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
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

/** The volume and the mute button, for a show over the whole window. */
export function SoundControls({ muted, onMuted }: { muted: boolean; onMuted(muted: boolean): void }) {
  return (
    <>
      <CaseVolume muted={muted} onUnmute={() => onMuted(false)} />
      <button
        type="button"
        onClick={() => {
          setSoundsMuted(!muted);
          onMuted(!muted);
        }}
        aria-label={muted ? t("Unmute sounds") : t("Mute sounds")}
        title={muted ? t("Sounds off") : t("Sounds on")}
        className="rounded-lg p-2 text-mist transition-colors hover:bg-white/10 hover:text-paper"
      >
        {muted ? <VolumeX className="size-5" /> : <Volume2 animateOnHover animateOnTap className="size-5" />}
      </button>
    </>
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
