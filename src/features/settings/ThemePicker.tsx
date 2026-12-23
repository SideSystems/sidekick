import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Play } from "lucide-react";
import { cn } from "@/lib/cn";
import { updateSettings, useSettings, type Settings } from "./settings";
import { t } from "@/i18n";

/** Each with a picture of Home in it, public/themes/previews/<value>.webp (640 × 400). */
export const THEMES: ReadonlyArray<{ value: Settings["theme"]; label: string }> = [
  { value: "sidekick", label: "SIDEKICK" },
  { value: "kick", label: "Kick" },
  { value: "gta6", label: "GTA VI" },
  { value: "doomsday", label: "Avengers: Doomsday" },
  { value: "stargazing", label: "Night sky" },
  { value: "tsushima", label: "Ghost of Tsushima" },
  { value: "metro", label: "Metro 2039" },
];

/** The announcement each theme came with, to play again on its own: its buttons switch the theme as they say, and nothing follows it. */
const INTROS: Partial<Record<Settings["theme"], () => void>> = {
  sidekick: () => void import("@/features/updates/SideKickThemeWelcome").then((m) => m.playSideKickThemeWelcome()),
  gta6: () => void import("@/features/updates/LeonidaWelcome").then((m) => m.previewLeonidaWelcome(true)),
  doomsday: () => void import("@/features/updates/DoomsdayWelcome").then((m) => m.previewDoomsdayWelcome(true)),
  stargazing: () => void import("@/features/updates/StargazingWelcome").then((m) => m.previewStargazingWelcome(true)),
  tsushima: () => void import("@/features/updates/TsushimaWelcome").then((m) => m.previewTsushimaWelcome(true)),
  metro: () => void import("@/features/updates/MetroWelcome").then((m) => m.previewMetroWelcome(true)),
};

/** The theme, picked from a row of pictures of Home: it scrolls sideways, by the arrows or a swipe, and opens at the current one. */
export function ThemePicker() {
  const theme = useSettings((s) => s.theme);
  const row = useRef<HTMLDivElement>(null);
  /** Whether there is more to scroll to on each side. */
  const [more, setMore] = useState({ left: false, right: false });

  const measure = () => {
    const el = row.current;
    if (!el) return;
    setMore({ left: el.scrollLeft > 2, right: el.scrollLeft < el.scrollWidth - el.clientWidth - 2 });
  };
  useEffect(() => {
    const el = row.current!;
    // scrollLeft and not scrollIntoView, which would scroll the settings page too.
    const current = el.querySelector<HTMLElement>("[aria-checked=true]");
    if (current) el.scrollLeft = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scroll = (direction: -1 | 1) => row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.7, behavior: "smooth" });

  return (
    <div className="flex flex-col gap-2.5 text-[0.8125rem] text-mist">
      <span className="flex flex-col gap-0.5">
        {t("Theme")}
        <span className="text-2xs leading-snug text-fog">
          {t(
            "Colours and pictures of the whole app. SIDEKICK also rearranges the whole window, Ghost of Tsushima and Metro 2039 rearrange Home.",
          )}
        </span>
      </span>
      <div className="relative">
        {/* The padding leaves room for the selected one's ring and the focus outline. */}
        <div
          ref={row}
          role="radiogroup"
          aria-label={t("Theme")}
          onScroll={measure}
          className="relative -mx-1 flex snap-x gap-3 overflow-x-auto scroll-px-1 p-1 [scrollbar-width:none]"
        >
          {THEMES.map(({ value, label }) => {
            const selected = value === theme;
            const intro = INTROS[value];
            return (
              <div key={value} className="relative shrink-0 snap-start">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => updateSettings({ theme: value })}
                  className="group flex w-56 flex-col gap-2 rounded-lg text-left"
                >
                  <span
                    className={cn(
                      "relative block aspect-[16/10] w-full overflow-hidden rounded-lg bg-ink ring-1 transition-shadow duration-150",
                      selected ? "ring-2 ring-signal" : "ring-white/10 group-hover:ring-white/30",
                    )}
                  >
                    <img
                      src={`/themes/previews/${value}.webp`}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="size-full object-cover transition-transform duration-300 ease-out-quick group-hover:scale-[1.03]"
                    />
                    {selected && (
                      <span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-signal text-signal-ink">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </span>
                  <span className={cn("truncate px-0.5 font-medium", selected ? "text-paper" : "text-fog group-hover:text-paper")}>
                    {t(label)}
                  </span>
                </button>
                {intro && (
                  <button
                    type="button"
                    onClick={intro}
                    className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-ink/85 px-2.5 py-1 text-2xs font-medium text-paper ring-1 ring-white/15 transition-colors duration-150 hover:bg-hover"
                  >
                    <Play className="size-3 fill-current" />
                    {t("Play intro")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {more.left && <Arrow side="left" onClick={() => scroll(-1)} />}
        {more.right && <Arrow side="right" onClick={() => scroll(1)} />}
      </div>
    </div>
  );
}

/** Over the pictures' edge. Not in the tab order: the keyboard moves through the themes themselves, which scroll into view. */
function Arrow({ side, onClick }: { side: "left" | "right"; onClick(): void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={side === "left" ? t("Previous themes") : t("More themes")}
      onClick={onClick}
      className={cn(
        // Centred on the pictures (140 px tall), not on the names under them.
        "absolute top-[74px] grid size-8 -translate-y-1/2 place-items-center rounded-full bg-ink/85 text-paper shadow-[0_4px_16px_rgb(0_0_0/0.6)] ring-1 ring-white/15 transition-colors duration-150 hover:bg-hover",
        side === "left" ? "left-1.5" : "right-1.5",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
