import { cn } from "@/lib/cn";
import { Toggle } from "@/features/settings/controls";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { AUDIO_PRESETS, MAX_BOOST_DB, audioValues, type AudioPreset, type AudioValues } from "./audioEnhancer";
import { t } from "@/i18n";

const CHOICES: Array<{ id: AudioPreset; label: string }> = [
  ...AUDIO_PRESETS.map((p) => ({ id: p.id, label: p.label })),
  { id: "custom", label: "Custom" },
];

const signed = (db: number) => `${db > 0 ? "+" : ""}${db} dB`;

/** Sound of streams and clips: a ready-made mix, with sliders that start from it and turn it into your own. */
export function AudioEnhancerSetting() {
  const preset = useSettings((s) => s.audioPreset);
  const bass = useSettings((s) => s.audioBass);
  const treble = useSettings((s) => s.audioTreble);
  const compression = useSettings((s) => s.audioCompression);
  const shown = audioValues(preset, { bass, treble, compression });
  const hint = AUDIO_PRESETS.find((p) => p.id === preset)?.hint ?? t("Your own mix");

  // Moving a slider starts from what is shown and makes it the custom mix.
  const adjust = (change: Partial<AudioValues>) =>
    updateSettings({
      audioPreset: "custom",
      audioBass: shown.bass,
      audioTreble: shown.treble,
      audioCompression: shown.compression,
      ...(change.bass !== undefined ? { audioBass: change.bass } : {}),
      ...(change.treble !== undefined ? { audioTreble: change.treble } : {}),
      ...(change.compression !== undefined ? { audioCompression: change.compression } : {}),
    });

  return (
    <div className="flex flex-col gap-2.5">
      <Toggle
        setting="audioOn"
        label={t("Sound enhancer")}
        hint={t("Also a button in the player. Keeps loud sounds from being too loud and quiet ones too quiet.")}
      />
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex min-w-0 flex-col gap-0.5">
          {t("Mix")}
          <span className="text-2xs text-fog">{t(hint)}</span>
        </span>
        <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={t("Sound")}>
          {CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={preset === choice.id}
              onClick={() => updateSettings({ audioPreset: choice.id })}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                preset === choice.id ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
              )}
            >
              {t(choice.label)}
            </button>
          ))}
        </div>
      </div>

      {
        <div className="flex flex-col gap-2 rounded-xl bg-ink/60 px-3 py-2.5">
          <Slider
            label={t("Bass")}
            min={-MAX_BOOST_DB}
            max={MAX_BOOST_DB}
            step={1}
            value={shown.bass}
            text={signed(shown.bass)}
            onChange={(bass) => adjust({ bass })}
          />
          <Slider
            label={t("Treble")}
            min={-MAX_BOOST_DB}
            max={MAX_BOOST_DB}
            step={1}
            value={shown.treble}
            text={signed(shown.treble)}
            onChange={(treble) => adjust({ treble })}
          />
          <Slider
            label={t("Even out")}
            min={0}
            max={1}
            step={0.05}
            value={shown.compression}
            text={`${Math.round(shown.compression * 100)}%`}
            onChange={(compression) => adjust({ compression })}
          />
        </div>
      }
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  text,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: string;
  onChange(value: number): void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 text-xs text-mist">
      {t(label)}
      <span className="flex items-center gap-2.5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-32 accent-signal"
          aria-label={label}
        />
        <span className="w-14 text-right font-mono text-xs text-fog tabular">{t(text)}</span>
      </span>
    </label>
  );
}
