import { useNow } from "@/components/useNow";
import { t } from "@/i18n";
import { FeaturedStream } from "./TsushimaFold";

/** Metro 2039's release day, as its Steam page lists it. */
const RELEASE = new Date(2027, 1, 4).getTime();
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const STENCIL = { fontFamily: "'Big Shoulders Stencil', Bahnschrift, sans-serif" };

/**
 * The Metro 2039 theme's opening of Home: the window's key art left open down to the foot of its logo (in the art, 525 to 659 of
 * its 900 units, MetroWelcome lines its own logo up with it), a featured stream in the dark storm on the right and the
 * countdown to the release in the ruins below it. The page starts below the title bar, so 56 px less; at least a little of the
 * page shows below.
 */
export function MetroFold() {
  return (
    <section aria-label="Metro 2039" className="relative h-[clamp(330px,690*var(--art)-56px,100vh-240px)]">
      <FeaturedStream />
      <Countdown />
    </section>
  );
}

function Countdown() {
  const left = RELEASE - useNow();
  const units: Array<[number, string]> = [
    [Math.floor(left / DAY_MS), t("days")],
    [Math.floor((left % DAY_MS) / HOUR_MS), t("hours")],
    [Math.floor((left % HOUR_MS) / MINUTE_MS), t("min")],
    [Math.floor((left % MINUTE_MS) / 1000), t("sec")],
  ];
  return (
    <div className="absolute right-8 bottom-4 flex flex-col items-end gap-2 [text-shadow:0_2px_18px_rgb(0_0_0/0.9)] motion-safe:animate-[fade-in_900ms_ease-out]">
      <span className="text-xs font-bold tracking-[0.35em] text-signal uppercase">
        {left > 0 ? t("Until the release") : t("Out now")} ·{" "}
        {new Date(RELEASE).toLocaleDateString(document.documentElement.lang || undefined)}
      </span>
      {left > 0 && (
        <div role="timer" aria-label={t("Until the release")} className="flex items-start">
          {units.map(([value, unit], i) => (
            <div key={unit} className="flex items-start">
              {i > 0 && (
                <span className="px-1.5 text-[3.5rem] leading-[0.85] font-extrabold text-paper/30" style={STENCIL}>
                  :
                </span>
              )}
              <div className="flex flex-col items-center gap-1.5">
                <span className="flex text-[3.5rem] leading-[0.85] font-extrabold text-paper" style={STENCIL}>
                  {/* Each digit in a box of its own: the stencil has no tabular figures, so a "1" would pull the row in. */}
                  {[...String(value).padStart(2, "0")].map((digit, k) => (
                    <span key={k} className="inline-block w-[0.5em] text-center">
                      {digit}
                    </span>
                  ))}
                </span>
                <span className="text-2xs font-bold tracking-[0.2em] text-mist uppercase">{unit}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
