import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { PartnerFrameTab } from "./PartnerBadge";
import { Record } from "./PartnerStages";

/** How long each act is held: a plain card, its badge, the first place on Home, the music. */
const ACTS_MS = [1100, 1900, 2100, 3000] as const;
const LAST = ACTS_MS.length - 1;

const PERKS = [
  ["SideKick Partner badge", "On your stream card and your channel, everywhere in SideKick."],
  ["A spot at the top of Home", "Live partners come first, above the recommendations, for everyone who uses SideKick."],
  ["Your music under your stream", "Viewers see the song you play on Spotify, with a spinning record."],
] as const;

const MOVE = "transition-[left,top,opacity,translate] duration-700 ease-out-quick";

/** What partners get: a small Home where each benefit happens to one stream, and the list beside it; a click goes to that benefit. */
export function PartnerPerks() {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [act, setAct] = useState<number>(still ? LAST : 0);
  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => setAct((a) => (a + 1) % ACTS_MS.length), ACTS_MS[act]);
    return () => clearTimeout(timer);
  }, [act, still]);
  return (
    <section className="grid items-center gap-x-14 gap-y-10 bg-ink/60 px-12 py-16 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <Demo act={act} />
      <div className="flex flex-col gap-5">
        <h2 className="px-5 font-display text-[2.5rem] leading-[1.08] font-bold tracking-[-0.035em] text-paper">
          {t("What's in it for you")}
        </h2>
        <ul className="flex flex-col gap-1.5">
          {PERKS.map(([title, text], i) => {
            const on = act === i + 1;
            return (
              <li key={title}>
                <button
                  type="button"
                  onClick={() => setAct(i + 1)}
                  className={cn(
                    "w-full rounded-xl px-5 py-3.5 text-left transition-colors duration-300",
                    on ? "bg-raised" : "hover:bg-raised/50",
                  )}
                >
                  <span
                    className={cn("block text-[1.0625rem] font-semibold transition-colors duration-300", on ? "text-signal" : "text-paper")}
                  >
                    {t(title)}
                  </span>
                  <span className="mt-0.5 block text-sm text-mist">{t(text)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="px-5 text-sm text-fog">{t("More benefits will come over time.")}</p>
      </div>
    </section>
  );
}

/** Everything is placed in percent of the box. The pictures are the key art of SideKick's own themes. */
function Demo({ act }: { act: number }) {
  const badge = act >= 1;
  const first = act >= 2;
  const music = act === LAST;
  return (
    <div aria-hidden className="relative aspect-[16/9.4] w-full overflow-hidden rounded-2xl bg-graphite ring-1 ring-white/[0.06]">
      <p
        className={cn(
          "absolute top-[5%] left-[4.5%] text-lg font-semibold text-paper",
          MOVE,
          first ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0",
        )}
      >
        {t("SideKick Partners")}
      </p>
      <p className={cn("absolute left-[4.5%] text-lg font-semibold text-paper", MOVE)} style={{ top: first ? "57%" : "5%" }}>
        {t("Recommended for you")}
      </p>
      {["/themes/metro/scene.jpg", "/themes/gta6/home.webp"].map((src, i) => (
        <div key={src} className={cn("absolute w-[28%]", MOVE)} style={{ left: `${4.5 + i * 31.5}%`, top: first ? "70%" : "18%" }}>
          <img src={src} alt="" loading="lazy" draggable={false} className="aspect-video w-full rounded-lg object-cover object-[70%_50%]" />
          <span className="mt-3 block h-2 w-3/4 rounded bg-seam-strong" />
          <span className="mt-1.5 block h-2 w-2/5 rounded bg-seam" />
        </div>
      ))}
      <div className={cn("absolute top-[18%] z-10 w-[28%]", MOVE)} style={{ left: first ? "4.5%" : "67.5%" }}>
        <div
          className={cn(
            "relative overflow-hidden rounded-lg transition-shadow duration-500",
            badge ? "shadow-[0_0_22px_-6px_var(--color-signal)] ring-2 ring-signal" : "ring-1 ring-white/[0.06]",
          )}
        >
          <img src="/themes/tsushima/scene.jpg" alt="" loading="lazy" draggable={false} className="aspect-video w-full object-cover" />
          <div
            className={cn("absolute inset-x-0 top-0 h-5 transition-transform duration-500 ease-out-quick", !badge && "-translate-y-full")}
          >
            <PartnerFrameTab />
          </div>
        </div>
        <p className="mt-2 truncate text-sm font-semibold text-paper">{t("Your stream")}</p>
      </div>
      <div
        className={cn(
          "absolute top-[21%] left-[36%] flex items-center gap-4 rounded-full bg-raised py-2.5 pr-7 pl-2.5",
          MOVE,
          music ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0",
        )}
      >
        <Record song={null} size={72} />
        <span>
          <span className="block text-lg leading-tight font-semibold text-paper">Midnight Drive</span>
          <span className="block text-sm text-mist">Neon Coast</span>
        </span>
      </div>
    </div>
  );
}
