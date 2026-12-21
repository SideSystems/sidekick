import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { StarSky } from "./starSky";
import { TsushimaScene } from "./TsushimaScene";
import { MetroScene } from "./MetroScene";
import { Palms, type PalmSpot } from "./Palms";
import { holeClip, useHoleClip } from "@/features/player/videoHole";

/** Height of the title bar band (sidebar top and toolbar, both h-14). */
const BAND_PX = 56;
/** Two pairs at the edges of the middle third; heights in px, the band being short. */
const BAND_PALMS: readonly PalmSpot[] = [
  { x: 0.37, height: 66, lean: 12 },
  { x: 0.395, height: 44, lean: -7 },
  { x: 0.63, height: 66, lean: -12 },
  { x: 0.605, height: 44, lean: 7 },
];

/**
 * The theme layers here lie under the whole window, the native player's video included: each is cut around that video
 * (`holeClip`, videoHole.ts) while mpv draws it under the page.
 */

/**
 * The GTA VI theme's sunset behind the title bar: a sky that fades into the app, a low sun glow and palm silhouettes at both
 * edges of the middle third. Purely decorative, under everything in the band. Off with the theme's pictures.
 */
export function ThemeSky() {
  const art = useSettings((s) => (s.themeArt ? s.theme : "kick"));
  if (art === "doomsday") return <StormBand />;
  if (art === "stargazing") return <NightSky />;
  if (art === "tsushima") return <TsushimaScene />;
  if (art === "metro") return <MetroScene />;
  if (art !== "gta6") return null;
  return (
    <div
      ref={holeClip}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10"
      style={{
        height: BAND_PX + 24,
        // Only the middle third of the window: it fades in and out at the sides, and down into the app.
        maskImage: "linear-gradient(#000 35%, transparent), linear-gradient(90deg, transparent 24%, #000 36%, #000 64%, transparent 76%)",
        maskComposite: "intersect",
        background:
          "radial-gradient(ellipse 12% 120% at 50% 100%, rgb(255 180 92 / 0.5), transparent 70%), linear-gradient(90deg, rgb(61 95 216 / 0.38), rgb(138 90 214 / 0.34) 35%, rgb(255 111 181 / 0.34) 62%, rgb(255 180 92 / 0.3))",
      }}
    >
      <Palms spots={BAND_PALMS} color="rgb(42 21 70 / 0.85)" />
    </div>
  );
}

/** The night sky theme's sky behind the whole window; the treeline shows on Home only. */
function NightSky() {
  const [location] = useLocation();
  return <StarSkyCanvas horizon={location === "/"} className="-z-10" underVideo />;
}

/**
 * A moving night sky filling its positioned parent (the night sky theme; its announcement has one too). `underVideo`: it lies
 * under the native player's video (the window's backdrop), so it is cut around it.
 */
export function StarSkyCanvas({ horizon, className, underVideo = false }: { horizon: boolean; className?: string; underVideo?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const attachCanvas = useHoleClip(canvas);
  useEffect(() => {
    const sky = new StarSky(canvas.current!, horizon);
    return () => sky.stop();
  }, [horizon]);
  return (
    <canvas
      ref={underVideo ? attachCanvas : canvas}
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 size-full", className)}
    />
  );
}

/**
 * The Doomsday theme's storm behind the title bar: the clouds from the top of its key art (above the figure), drifting slowly
 * sideways and fading down into the app. Darkened so the search and logo stay readable. Purely decorative, under the band.
 */
function StormBand() {
  return (
    <div
      ref={holeClip}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden [mask-image:linear-gradient(#000_45%,transparent)]"
      style={{ height: BAND_PX + 40 }}
    >
      <div
        data-decor-anim
        className="absolute inset-y-0 -left-[6%] w-[112%] motion-safe:animate-[storm-drift_60s_ease-in-out_infinite_alternate]"
        style={{
          background:
            "linear-gradient(rgb(7 10 9 / 0.45), rgb(7 10 9 / 0.45)), url(/themes/doomsday/home.webp) 50% 8% / 100% auto no-repeat",
        }}
      />
    </div>
  );
}

/**
 * Home's top in the GTA VI theme: the Xero Gas wallpaper with Lucia and Jason (public/themes/gta6/home.webp) across the page
 * at its own proportions, darkened on the left where the logo and countdown (ThemeBanner) stand, fading into the panel
 * below. It scrolls with the page. Off with the pictures.
 */
export function HomeSunset() {
  const show = useSettings((s) => s.theme === "gta6" && s.themeArt);
  if (!show) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 aspect-[5120/2160] min-h-[560px] [mask-image:linear-gradient(#000_62%,transparent)]"
      style={{
        background:
          "linear-gradient(90deg, rgb(18 10 31 / 0.6), rgb(18 10 31 / 0.15) 42%, transparent 60%), linear-gradient(180deg, rgb(18 10 31 / 0.35), transparent 25%), url(/themes/gta6/home.webp) 50% 0% / cover no-repeat",
      }}
    />
  );
}
