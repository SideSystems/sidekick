/** The first-run tour's theme step: the themes as pictures of Home, the whole app (the tour too) switching the moment one is picked. */
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { THEMES } from "@/features/settings/ThemePicker";
import { updateSettings, useSettings } from "@/features/settings/settings";
import type { WizardStep } from "@/features/wizard/WizardShell";
import { t } from "@/i18n";

const preview = (theme: string) => `/themes/previews/${theme}.webp`;

function ThemeGrid() {
  const theme = useSettings((s) => s.theme);
  return (
    <div role="radiogroup" aria-label={t("Theme")} className="grid grid-cols-3 gap-3">
      {THEMES.map(({ value, label }) => {
        const selected = value === theme;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => updateSettings({ theme: value })}
            className="group flex min-w-0 flex-col gap-1.5 text-left"
          >
            <span
              className={cn(
                "relative block aspect-[16/10] w-full overflow-hidden rounded-lg bg-ink ring-1 transition-[box-shadow,translate] duration-200 ease-out-quick group-hover:-translate-y-0.5 group-active:translate-y-0",
                selected ? "ring-2 ring-signal" : "ring-white/10 group-hover:ring-white/30",
              )}
            >
              <img src={preview(value)} alt="" draggable={false} className="size-full object-cover" />
              <span
                className={cn(
                  "absolute top-1.5 right-1.5 grid size-4.5 place-items-center rounded-full bg-signal text-signal-ink transition-[scale,opacity] duration-200 ease-out-quick",
                  selected ? "scale-100 opacity-100" : "scale-50 opacity-0",
                )}
              >
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
            </span>
            <span
              className={cn(
                "truncate px-0.5 text-2xs font-medium transition-colors",
                selected ? "text-paper" : "text-fog group-hover:text-mist",
              )}
            >
              {t(label)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Home in the picked theme, large; a new pick fades in over the last. */
function ThemeStage() {
  const theme = useSettings((s) => s.theme);
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-ink shadow-[var(--shadow-pop)] ring-1 ring-white/[0.08]">
      {THEMES.map(({ value }) => (
        <img
          key={value}
          src={preview(value)}
          alt=""
          draggable={false}
          className={cn(
            "absolute inset-0 size-full object-cover transition-[opacity,scale] duration-500 ease-out-quick",
            value === theme ? "scale-100 opacity-100" : "scale-[1.04] opacity-0",
          )}
        />
      ))}
    </div>
  );
}

export const THEME_STEP: WizardStep = {
  id: "theme",
  get label() {
    return t("Look");
  },
  get eyebrow() {
    return t("Look");
  },
  title: ["Pick your ", "theme", ""],
  get text() {
    return t(
      "The whole app changes colour right away, this tour too. SIDEKICK also rearranges the whole window, Ghost of Tsushima and Metro 2039 rearrange Home. You can change it any time in Settings.",
    );
  },
  controls: <ThemeGrid />,
  stage: <ThemeStage />,
};
