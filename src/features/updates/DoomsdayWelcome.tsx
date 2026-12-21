import { useEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Button } from "@/components/Button";
import { readPersisted, writePersisted } from "@/lib/persist";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { Bolts, useStrikes } from "@/app/DoomsdayStorm";
import { boltPath } from "@/app/boltPath";

/** A bolt from the top of the window down to somewhere in its upper two thirds, lighting the clouds round it. */
function stormBolt() {
  const r = Math.random;
  const x = r() * window.innerWidth;
  const end: [number, number] = [x + (r() - 0.5) * 300, 200 + r() * window.innerHeight * 0.5];
  return { d: boltPath([x, -10], end, 0.45), flash: { x, y: end[1] / 2 }, hole: null };
}

const STORAGE_KEY = "doomsday-welcome";

/** Open, and whether this is only a preview (nothing remembered or changed). */
const useDoomsday = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));
/** Played on its own from the theme picker: it closes without going on to the next announcement. */
let solo = false;

/** Where the dialog leads when it closes: the night sky announcement (which goes on to the Big Picture offer), or its preview. */
function next(preview: boolean): void {
  void import("./StargazingWelcome").then((m) => (preview ? m.previewStargazingWelcome() : m.offerStargazingWelcome()));
}

/**
 * After the release notes of the update that brought the Avengers: Doomsday theme: its announcement, once, whatever theme is
 * on (it is not the default, so this is where people hear of it). Anyone who already saw it goes straight on.
 */
export async function offerDoomsdayWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useDoomsday.setState({ open: true, preview: false });
}

/** Opens the announcement to see how it looks; remembers and changes nothing. `alone`, from the theme picker: for real (its buttons switch the theme), with nothing after it. */
export function previewDoomsdayWelcome(alone = false): void {
  solo = alone;
  useDoomsday.setState({ open: true, preview: !alone });
}

/** `theme`: what to switch to on the way out, or null to leave the look as it is. */
function close(theme: "doomsday" | "kick" | null): void {
  const { preview } = useDoomsday.getState();
  useDoomsday.setState({ open: false });
  if (!preview) {
    if (theme) updateSettings(theme === "doomsday" ? { theme, themeArt: true } : { theme });
    void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  }
  if (solo) solo = false;
  else next(preview);
}

/**
 * "Doomsday is coming": the storm, the film's title and what the theme brings. With the theme already on it offers the way back
 * to Kick green; otherwise it offers to turn it on.
 */
export function DoomsdayWelcome() {
  const open = useDoomsday((s) => s.open);
  // The storm raging round the dialog: bolts from above anywhere in the window, passing behind it.
  const bolts = useStrikes(open, stormBolt, 900, 2200);
  const on = useSettings((s) => s.theme === "doomsday");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(null);
      if (event.key === "Enter") close(on ? null : "doomsday");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, on]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Doomsday is coming")}
      onClick={() => close(null)}
      className="fixed inset-0 z-[190] flex items-center justify-center overflow-hidden bg-black/80 backdrop-blur-md motion-safe:animate-[fade-in_400ms_ease-out]"
    >
      {/* The storm's clouds filling the window round the dialog, dark and drifting, then its lightning; the dialog stands over both. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute inset-y-0 -left-[6%] w-[112%] opacity-70 motion-safe:animate-[storm-drift_40s_ease-in-out_infinite_alternate]"
          style={{
            background:
              "radial-gradient(ellipse 45% 50% at 50% 50%, rgb(0 0 0 / 0.75), transparent 75%), linear-gradient(rgb(0 0 0 / 0.35), rgb(0 0 0 / 0.35)), url(/themes/doomsday/home.webp) 50% 20% / cover no-repeat",
          }}
        />
        <Bolts bolts={bolts} />
      </div>
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative z-10 flex max-h-[94vh] w-[720px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-[#0c110f] shadow-[0_40px_140px_-20px_rgb(125_255_180/0.35),0_0_0_1px_rgb(125_255_180/0.14)] motion-safe:animate-[pop-in_520ms_var(--ease-out-quick)]"
      >
        {/* The storm drifting in slowly, its figure on the right; the title and heading stand in the dark on the left. It gives up
            height first on a short window; the layout follows the dialog's own width (container queries), not the window's. */}
        <div className="relative isolate h-[clamp(200px,40vh,340px)] shrink-0 overflow-hidden">
          <img
            src="/themes/doomsday/home.webp"
            alt=""
            draggable={false}
            className="absolute inset-0 -z-10 size-full object-cover object-[58%_25%] motion-safe:animate-[leonida-drift_16s_ease-out_both]"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#070a09]/90 via-[#070a09]/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-gradient-to-t from-[#0c110f] to-transparent" />
          <div className="flex h-full flex-col justify-center gap-3 px-6 @[600px]:gap-4 @[600px]:px-9">
            <img
              src="/themes/doomsday/title.webp"
              alt="Avengers: Doomsday"
              draggable={false}
              className="h-[clamp(52px,10vh,92px)] w-auto self-start drop-shadow-[0_6px_24px_rgb(0_0_0/0.8)] motion-safe:animate-[pop-in_700ms_var(--ease-out-quick)_250ms_both]"
            />
            <div className="motion-safe:animate-[fade-in_700ms_ease-out_550ms_both]">
              <p className="text-xs font-bold tracking-[0.35em] text-signal uppercase">{t("New in SideKick")}</p>
              <h2 className="mt-2 max-w-[20ch] font-doom text-[2rem] leading-[0.95] font-black tracking-[0.01em] text-paper uppercase [text-shadow:0_0_22px_rgb(125_255_180/0.4),0_2px_20px_rgb(0_0_0/0.9)] @[600px]:text-[3rem]">
                {t("Doomsday is coming")}
              </h2>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-2 pb-6 @[600px]:px-9 @[600px]:pb-7">
          <p className="max-w-[56ch] text-[0.9375rem] leading-relaxed text-mist">
            {on
              ? t(
                  "For the premiere of Avengers: Doomsday on 18 December, SideKick has a new theme in the colours of his storm. It is on now:",
                )
              : t("For the premiere of Avengers: Doomsday on 18 December, SideKick has a new theme in the colours of his storm:")}
          </p>
          <ul className="grid gap-x-6 gap-y-2.5 @[640px]:grid-cols-3">
            {[
              t("Storm-green colours across the app"),
              t("Lightning over the title bar and Home"),
              t("The countdown to the premiere on Home"),
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5 text-[0.8125rem] leading-snug text-paper">
                <span
                  aria-hidden
                  className="mt-[5px] size-2 shrink-0 rotate-45 rounded-[2px] bg-signal shadow-[0_0_8px_rgb(125_255_180/0.7)]"
                />
                {line}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3 border-t border-seam pt-5 @[640px]:flex-row @[640px]:items-center @[640px]:justify-between">
            <p className="text-xs text-fog">{t("You can switch it off any time in Settings, General, Appearance.")}</p>
            <div className="flex shrink-0 justify-end gap-2">
              {on ? (
                <>
                  <Button variant="ghost" onClick={() => close("kick")}>
                    {t("Back to Kick green")}
                  </Button>
                  <Button variant="primary" onClick={() => close(null)} className="px-6">
                    {t("Let's go")}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" onClick={() => close(null)}>
                    {t("Not now")}
                  </Button>
                  <Button variant="primary" onClick={() => close("doomsday")} className="px-6">
                    {t("Summon the storm")}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("doomsday-welcome", DoomsdayWelcome);
