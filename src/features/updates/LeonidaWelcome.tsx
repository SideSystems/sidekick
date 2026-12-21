import { useEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Button } from "@/components/Button";
import { readPersisted, writePersisted } from "@/lib/persist";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

const STORAGE_KEY = "leonida-welcome";

/** Open, and whether this is only a preview (nothing remembered). */
const useLeonida = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));
/** Played on its own from the theme picker: it closes without going on to the next announcement. */
let solo = false;

/** Where the dialog leads when it closes: the Big Picture offer after an update, its preview after a preview. */
function next(preview: boolean): void {
  void import("@/features/bigpicture/BigPictureIntro").then((m) => (preview ? m.previewBigPictureIntro() : m.offerBigPicture()));
}

/**
 * After the release notes of the update that brought the GTA VI theme: the welcome to Leonida, once. Shown only while the
 * theme is on (it is the default); anyone who already saw it, or switched the theme off, goes straight on.
 */
export async function offerLeonidaWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen || useSettings.getState().theme !== "gta6") return next(false);
  useLeonida.setState({ open: true, preview: false });
}

/** Opens the welcome to see how it looks; remembers nothing. `alone`, from the theme picker: for real (its buttons switch the theme), with nothing after it. */
export function previewLeonidaWelcome(alone = false): void {
  solo = alone;
  useLeonida.setState({ open: true, preview: !alone });
}

function close(keepTheme: boolean): void {
  const { preview } = useLeonida.getState();
  useLeonida.setState({ open: false });
  if (!keepTheme && !preview) updateSettings({ theme: "kick" });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (solo) solo = false;
  else next(preview);
}

/** "Leonida has arrived": the wallpaper, the VI logo and what the theme brings, with the way back to Kick green. */
export function LeonidaWelcome() {
  const open = useLeonida((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter") close(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Welcome to Leonida")}
      onClick={() => close(true)}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-ink/75 backdrop-blur-md motion-safe:animate-[fade-in_240ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative flex max-h-[94vh] w-[720px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-graphite shadow-[0_40px_120px_-20px_rgb(255_95_174/0.45),0_0_0_1px_rgb(255_255_255/0.08)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)]"
      >
        {/* The picture: Lucia and Jason at Xero Gas, drifting in slowly; the logo and title stand on its open sky. It gives up
            height first on a short window; the layout follows the dialog's own width (container queries), not the window's. */}
        <div className="relative isolate h-[clamp(190px,38vh,330px)] shrink-0 overflow-hidden">
          <img
            src="/themes/gta6/home.webp"
            alt=""
            draggable={false}
            className="absolute inset-0 -z-10 size-full object-cover object-[62%_20%] motion-safe:animate-[leonida-drift_14s_ease-out_both]"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#120a1f]/85 via-[#120a1f]/35 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-gradient-to-t from-graphite to-transparent" />
          <div className="flex h-full flex-col justify-center gap-3 px-6 @[600px]:gap-4 @[600px]:px-9">
            <img
              src="/themes/gta6/vi.webp"
              alt="GTA VI"
              draggable={false}
              className="h-[clamp(40px,8vh,72px)] w-auto self-start motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)_200ms_both]"
            />
            <div className="motion-safe:animate-[fade-in_500ms_ease-out_350ms_both]">
              <p className="text-xs font-extrabold tracking-[0.35em] text-white/85 uppercase [text-shadow:1px_1px_0_#2a0b3d]">
                {t("New in SideKick")}
              </p>
              <h2
                className="mt-2 max-w-[22ch] font-[Bungee,system-ui] text-[1.5rem] leading-[1.05] text-white @[600px]:text-[2.125rem]"
                style={{ textShadow: "2px 2px 0 #2a0b3d, -2px 2px 0 #2a0b3d, 2px -2px 0 #2a0b3d, -2px -2px 0 #2a0b3d, 4px 4px 0 #2a0b3d" }}
              >
                {t("Leonida has arrived")}
              </h2>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-2 pb-6 @[600px]:px-9 @[600px]:pb-7">
          <p className="max-w-[56ch] text-[0.9375rem] leading-relaxed text-mist">
            {t("For the GTA VI release on 19 November, SideKick has a new theme in the colours of Leonida's sunset. It is on now:")}
          </p>
          <ul className="grid gap-x-6 gap-y-2.5 @[640px]:grid-cols-3">
            {[t("Sunset colours across the app"), t("A loading screen with palms"), t("The countdown to the release on Home")].map(
              (line) => (
                <li key={line} className="flex items-start gap-2.5 text-[0.8125rem] leading-snug text-paper">
                  <span
                    aria-hidden
                    className="mt-[5px] size-2 shrink-0 rotate-45 rounded-[2px] bg-gradient-to-br from-[#5b7cf0] via-signal to-[#ffb057]"
                  />
                  {line}
                </li>
              ),
            )}
          </ul>
          <div className="flex flex-col gap-3 border-t border-seam pt-5 @[640px]:flex-row @[640px]:items-center @[640px]:justify-between">
            <p className="text-xs text-fog">{t("You can switch it off any time in Settings, General, Appearance.")}</p>
            <div className="flex shrink-0 justify-end gap-2">
              <Button variant="ghost" onClick={() => close(false)}>
                {t("Back to Kick green")}
              </Button>
              <Button variant="primary" onClick={() => close(true)} className="px-6">
                {t("Let's go")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("leonida-welcome", LeonidaWelcome);
