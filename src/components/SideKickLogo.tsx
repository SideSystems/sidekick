import { cn } from "@/lib/cn";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

import mark from "../../assets/logo-mark.svg";

/** The wordmark: the two-triangle mark, then "Side" in the text colour and "Kick" in the theme's accent. */

/** Geist's capitals stand about this much of the font size tall. */
const GEIST_CAP = 0.7;
/** The mark stands a little taller than the capitals, so it reads as an icon next to them. */
const MARK_SCALE = 1.5;

/** Bungee's capitals stand about this much of the font size tall: the lettered wordmark matches the default one's height. */
const BUNGEE_CAP = 0.74;
/** The same for Big Shoulders Display (Doomsday theme). */
const BIG_SHOULDERS_CAP = 0.72;
/** And for Libre Baskerville (Ghost of Tsushima theme). */
const BASKERVILLE_CAP = 0.77;

export function SideKickLogo({ height = 18, className }: { height?: number; className?: string }) {
  const theme = useSettings((s) => s.theme);
  const lettered = theme === "gta6";
  // The SIDEKICK theme's mark has both colours already; its accent may be Twitch's purple.
  const accent = theme === "sidekick" ? undefined : "text-signal";
  // The Doomsday theme letters it in Big Shoulders, like the title and countdown on Home.
  if (theme === "doomsday") {
    return (
      <span
        role="img"
        aria-label={t("SideKick")}
        className={cn("shrink-0 font-doom leading-none font-black whitespace-nowrap uppercase", className)}
        style={{ fontSize: height / BIG_SHOULDERS_CAP }}
      >
        <span className="text-paper">Side</span>
        <span className="text-signal">Kick</span>
      </span>
    );
  }
  // The Metro 2039 theme letters it in the stencil of its headings.
  if (theme === "metro") {
    return (
      <span
        role="img"
        aria-label={t("SideKick")}
        className={cn("shrink-0 font-display leading-none font-extrabold whitespace-nowrap uppercase", className)}
        style={{ fontSize: height / BIG_SHOULDERS_CAP }}
      >
        <span className="text-paper">Side</span>
        <span className="text-signal">Kick</span>
      </span>
    );
  }
  // The Ghost of Tsushima theme letters it in the serif of its headings.
  if (theme === "tsushima") {
    return (
      <span
        role="img"
        aria-label={t("SideKick")}
        className={cn("shrink-0 font-display leading-none font-bold whitespace-nowrap", className)}
        style={{ fontSize: height / BASKERVILLE_CAP }}
      >
        <span className="text-paper">Side</span>
        <span className="text-signal">Kick</span>
      </span>
    );
  }
  // The GTA VI theme letters the wordmark in Bungee, like its loading screen, with the same drop shadow.
  if (lettered) {
    return (
      <span
        role="img"
        aria-label={t("SideKick")}
        className={cn("shrink-0 font-[Bungee,system-ui] leading-none tracking-[0.02em] whitespace-nowrap", className)}
        style={{
          fontSize: height / BUNGEE_CAP,
          textShadow: `${height / 12}px ${height / 12}px 0 #3a1460, 0 0 ${height * 0.8}px rgb(255 95 174 / 0.45)`,
        }}
      >
        <span className="text-paper">SIDE</span>
        <span className="text-signal">KICK</span>
      </span>
    );
  }
  return (
    <span
      role="img"
      aria-label={t("SideKick")}
      className={cn("inline-flex shrink-0 items-center font-sans leading-none font-bold whitespace-nowrap", className)}
      style={{ fontSize: height / GEIST_CAP, gap: height * 0.4 }}
    >
      <img src={mark} alt="" draggable={false} style={{ height: height * MARK_SCALE, width: height * MARK_SCALE }} />
      <span>
        Side<span className={accent}>Kick</span>
      </span>
    </span>
  );
}
