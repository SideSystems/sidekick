import { useEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Button } from "@/components/Button";
import { readPersisted, writePersisted } from "@/lib/persist";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { StarSkyCanvas } from "@/app/ThemeSky";

const STORAGE_KEY = "stargazing-welcome";

/** Open, and whether this is only a preview (nothing remembered or changed). */
const useStargazing = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));
/** Played on its own from the theme picker: it closes without going on to the next announcement. */
let solo = false;

/** Where the dialog leads when it closes: the Big Picture offer after an update, its preview after a preview. */
function next(preview: boolean): void {
  void import("@/features/bigpicture/BigPictureIntro").then((m) => (preview ? m.previewBigPictureIntro() : m.offerBigPicture()));
}

/**
 * After the Doomsday announcement in the update that brought the night sky theme: its announcement, once, whatever theme is
 * on (it is not the default, so this is where people hear of it). Anyone who already saw it goes straight on.
 */
export async function offerStargazingWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useStargazing.setState({ open: true, preview: false });
}

/** Opens the announcement to see how it looks; remembers and changes nothing. `alone`, from the theme picker: for real (its buttons switch the theme), with nothing after it. */
export function previewStargazingWelcome(alone = false): void {
  solo = alone;
  useStargazing.setState({ open: true, preview: !alone });
}

/** `theme`: what to switch to on the way out, or null to leave the look as it is. */
function close(theme: "stargazing" | "kick" | null): void {
  const { preview } = useStargazing.getState();
  useStargazing.setState({ open: false });
  if (!preview) {
    if (theme) updateSettings(theme === "stargazing" ? { theme, themeArt: true } : { theme });
    void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  }
  if (solo) solo = false;
  else next(preview);
}

/**
 * "Night sky": over the dimmed app, a card whose header is the theme's own moving sky with its treeline.
 * With the theme already on it offers the way back to Kick green; otherwise it offers to turn it on.
 */
export function StargazingWelcome() {
  const open = useStargazing((s) => s.open);
  const on = useSettings((s) => s.theme === "stargazing");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(null);
      if (event.key === "Enter") close(on ? null : "stargazing");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, on]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Night sky")}
      onClick={() => close(null)}
      className="fixed inset-0 z-[190] flex items-center justify-center overflow-hidden bg-black/80 backdrop-blur-md motion-safe:animate-[fade-in_400ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative z-10 flex max-h-[94vh] w-[680px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-[#07080b] shadow-[0_40px_140px_-20px_rgb(143_211_255/0.22),0_0_0_1px_rgb(143_211_255/0.12)] motion-safe:animate-[pop-in_520ms_var(--ease-out-quick)]"
      >
        {/* The theme itself as the header: the live sky over a treeline, the title in the sky above it. */}
        <div className="relative isolate h-[clamp(200px,40vh,330px)] shrink-0 overflow-hidden">
          <StarSkyCanvas horizon className="-z-10" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-6 bg-gradient-to-t from-[#07080b] to-transparent" />
          <div className="flex h-full flex-col justify-center gap-2 px-6 pb-10 @[600px]:px-9">
            <p className="text-xs font-bold tracking-[0.35em] text-[#8fd3ff] uppercase motion-safe:animate-[fade-in_700ms_ease-out_250ms_both]">
              {t("New in SideKick")}
            </p>
            <h2 className="text-[2.5rem] leading-none font-light tracking-[0.04em] text-white [text-shadow:0_0_28px_rgb(143_211_255/0.45)] motion-safe:animate-[fade-in_1200ms_ease-out_400ms_both] @[600px]:text-[3.5rem]">
              {t("Night sky")}
            </h2>
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-4 pb-6 @[600px]:px-9 @[600px]:pb-7">
          <p className="max-w-[56ch] text-[0.9375rem] leading-relaxed text-[#b5b8c0]">
            {on
              ? t("SideKick has a new theme: a calm night sky behind the whole app. It is on now:")
              : t("SideKick has a new theme: a calm night sky behind the whole app:")}
          </p>
          <ul className="grid gap-x-6 gap-y-2.5 @[600px]:grid-cols-3">
            {[t("Stars drifting slowly across the sky"), t("A shooting star now and then"), t("Black panels the stars show through")].map(
              (line) => (
                <li key={line} className="flex items-start gap-2.5 text-[0.8125rem] leading-snug text-[#f3f4f6]">
                  <svg
                    aria-hidden
                    viewBox="0 0 12 12"
                    className="mt-[3px] size-3 shrink-0 fill-[#8fd3ff] drop-shadow-[0_0_4px_rgb(143_211_255/0.8)]"
                  >
                    <path d="M6 0l1.1 4.9L12 6l-4.9 1.1L6 12 4.9 7.1 0 6l4.9-1.1z" />
                  </svg>
                  {line}
                </li>
              ),
            )}
          </ul>
          <div className="flex flex-col gap-3 border-t border-white/[0.06] pt-5 @[600px]:flex-row @[600px]:items-center @[600px]:justify-between">
            <p className="text-xs text-[#8b8f99]">{t("You can switch it off any time in Settings, General, Appearance.")}</p>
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
                  <Button variant="primary" onClick={() => close("stargazing")} className="px-6">
                    {t("Turn on the night sky")}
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
mountLazyOverlay("stargazing-welcome", StargazingWelcome);
