import { useNow } from "@/components/useNow";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** GTA VI release day, as Rockstar announced it. */
const RELEASE = new Date(2026, 10, 19).getTime();
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

/** The logo's ink, outlining white digits like its lettering. */
const INK = "#2a0b3d";
const DIGIT_SHADOW = [
  ...[
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
    [2, 2],
    [-2, 2],
    [2, -2],
    [-2, -2],
  ].map(([x, y]) => `${x}px ${y}px 0 ${INK}`),
  `4px 4px 0 ${INK}`,
].join(", ");

/**
 * The GTA VI theme's opening of Home, standing on the page's wallpaper (HomeSunset) rather than in a box: the logo and the
 * countdown in the open sky on the left, leaving Lucia and Jason on the right of the picture uncovered.
 */
export function ThemeBanner() {
  const theme = useSettings((s) => (s.themeArt ? s.theme : "kick"));
  if (theme === "doomsday") return <DoomsdayBanner />;
  if (theme !== "gta6") return null;
  return (
    <section
      aria-label="Grand Theft Auto VI"
      className="flex min-h-[380px] flex-wrap items-center gap-x-12 gap-y-6 motion-safe:animate-[fade-in_500ms_ease-out]"
    >
      <img
        src="/themes/gta6/logo.webp"
        alt="Grand Theft Auto VI"
        draggable={false}
        className="h-[170px] w-auto motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)]"
      />
      <Countdown />
    </section>
  );
}

/** Avengers: Doomsday in cinemas, as Marvel lists it (marvel.com, movies.disney.com). */
const DOOMSDAY = new Date(2026, 11, 18).getTime();
const DOOM_FACE = "font-doom font-black leading-[0.8]";

/** His lines from the film's D23 footage and Disney+ teaser, as public/boot-theme.js has them for the splash: keep the two in step. */
const DOOM_LINES = ["Hell answers to me.", "Now you must answer to me. For I am Doom."];
/** The line the splash showed this start, else one of them: the same for the whole run. */
const doomLine =
  DOOM_LINES[(window as { __doomLine?: number }).__doomLine ?? Math.floor(Math.random() * DOOM_LINES.length)] ?? DOOM_LINES[0]!;

/**
 * The Doomsday theme's opening of Home, on the storm (HomeStorm): the title on the left and the countdown on the right, so the
 * figure in the middle of the picture stays clear. Narrow windows stack them.
 */
function DoomsdayBanner() {
  const left = DOOMSDAY - useNow();
  const units: Array<[number, string]> = [
    [Math.floor(left / DAY_MS), t("days")],
    [Math.floor((left % DAY_MS) / HOUR_MS), t("hours")],
    [Math.floor((left % HOUR_MS) / MINUTE_MS), t("min")],
    [Math.floor((left % MINUTE_MS) / 1000), t("sec")],
  ];
  return (
    <section
      aria-label="Avengers: Doomsday"
      className="flex min-h-[420px] flex-wrap items-end justify-between gap-x-12 gap-y-8 pb-4 [text-shadow:0_2px_24px_rgb(0_0_0/0.6)] motion-safe:animate-[fade-in_500ms_ease-out]"
    >
      <div className="flex max-w-[520px] flex-col gap-4">
        <img
          src="/themes/doomsday/logo.webp"
          alt="Avengers: Doomsday"
          draggable={false}
          className="h-[200px] w-auto drop-shadow-[0_8px_30px_rgb(0_0_0/0.7)] motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)]"
        />
        <p className="text-base text-mist">{left > 0 ? t("In cinemas from Thursday 18 December.") : t("In cinemas now.")}</p>
      </div>
      <div className="flex flex-col items-end gap-8">
        {/* His line, over the countdown, in the countdown's lettering, balanced so no word is left alone on a line, and signed. */}
        <figure className="m-0 flex max-w-[620px] flex-col items-end gap-2">
          <blockquote className="m-0 text-right font-doom text-[2.75rem] leading-[0.95] font-black tracking-[0.02em] text-balance text-[#a9b8b0] uppercase [text-shadow:0_0_2px_rgb(0_0_0/0.9),0_4px_28px_rgb(0_0_0/0.95),0_0_44px_rgb(30_120_70/0.35)]">
            {t(doomLine)}
          </blockquote>
          <figcaption className="text-xs font-bold tracking-[0.3em] text-signal-dim/80 uppercase [text-shadow:0_2px_12px_rgb(0_0_0/0.9)]">
            {t("Doctor Doom")}
          </figcaption>
        </figure>
        {left > 0 && (
          <div role="timer" aria-label={t("Until the premiere")} className="flex items-start">
            {units.map(([value, unit], i) => (
              <div key={unit} className="flex items-start">
                {i > 0 && <span className={cn(DOOM_FACE, "px-3 text-[6rem] text-paper/35")}>:</span>}
                <div className="flex flex-col items-center gap-3">
                  <span className={cn(DOOM_FACE, "flex text-[6rem]", i === 0 ? "text-signal" : "text-paper")}>
                    {/* Each digit in a box of its own fixed width: Big Shoulders has no tabular figures, so a "1" would pull the row in. */}
                    {[...(i === 0 ? String(value) : String(value).padStart(2, "0"))].map((digit, k) => (
                      <span key={k} className="inline-block w-[0.52em] text-center">
                        {digit}
                      </span>
                    ))}
                  </span>
                  <span className="text-xs font-bold tracking-[0.2em] text-mist uppercase">{unit}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Countdown() {
  const left = RELEASE - useNow();
  if (left <= 0) {
    return (
      <p className="text-center font-[Bungee,system-ui] text-5xl text-white" style={{ textShadow: DIGIT_SHADOW }}>
        {t("Out now")}
      </p>
    );
  }
  const units: Array<[number, string]> = [
    [Math.floor(left / DAY_MS), t("days")],
    [Math.floor((left % DAY_MS) / HOUR_MS), t("hours")],
    [Math.floor((left % HOUR_MS) / MINUTE_MS), t("min")],
    [Math.floor((left % MINUTE_MS) / 1000), t("sec")],
  ];
  return (
    <div className="flex flex-col items-start gap-3">
      <span className="text-xs font-extrabold tracking-[0.4em] text-white uppercase [text-shadow:1px_1px_0_#2a0b3d,0_0_12px_rgb(42_11_61/0.6)]">
        {t("Until the release")}
      </span>
      <div className="flex items-start">
        {units.map(([value, unit], i) => (
          <span key={unit} className="flex items-start">
            {i > 0 && (
              <span className="px-2 font-[Bungee,system-ui] text-[3.25rem] leading-none text-white/70" style={{ textShadow: DIGIT_SHADOW }}>
                :
              </span>
            )}
            <span className="flex min-w-[2.6ch] flex-col items-center gap-2">
              <span className="font-[Bungee,system-ui] text-[3.25rem] leading-none text-white tabular" style={{ textShadow: DIGIT_SHADOW }}>
                {String(value).padStart(2, "0")}
              </span>
              <span className="text-2xs font-bold tracking-[0.2em] text-white/80 uppercase [text-shadow:1px_1px_0_#2a0b3d]">{unit}</span>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
