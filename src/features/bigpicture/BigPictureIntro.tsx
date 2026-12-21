import { useEffect } from "react";
import { createPortal } from "react-dom";
import { z } from "zod";
import { create } from "zustand";
import { Gamepad2 } from "lucide-react";
import { readPersisted, writePersisted } from "@/lib/persist";
import { useUi } from "@/app/ui";
import { openBigPicture } from "./bigPicture";
import { t } from "@/i18n";

const STORAGE_KEY = "big-picture-intro-seen";

const useIntro = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Shows the offer as it looks, without remembering anything (Settings → Updates). */
export function previewBigPictureIntro(): void {
  useIntro.setState({ open: true, preview: true });
}

/**
 * After an update, once the release notes are closed: asks once whether to try Big Picture. Not for someone who has already seen the
 * question or is in Big Picture now.
 */
export async function offerBigPicture(): Promise<void> {
  if (useUi.getState().bigPicture) return;
  const seen = await readPersisted(STORAGE_KEY, z.boolean()).catch(() => undefined);
  if (seen) return;
  useIntro.setState({ open: true, preview: false });
}

function close(): void {
  const { preview } = useIntro.getState();
  useIntro.setState({ open: false, preview: false });
  if (preview) return;
  void writePersisted(STORAGE_KEY, true).catch(() => undefined);
}

export function BigPictureIntro() {
  const open = useIntro((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Try Big Picture")}
      onClick={close}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[pop-in_180ms_var(--ease-out-quick)]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-[520px] max-w-[92vw] flex-col items-center gap-6 overflow-hidden rounded-[28px] bg-gradient-to-b from-[#161b19]/95 to-[#0a0d0c]/95 px-10 py-10 text-center shadow-[0_60px_140px_-30px_#000,inset_0_1px_0_rgb(255_255_255/0.06)]"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 size-[22rem] -translate-x-1/2 rounded-full bg-signal/15 blur-[90px]"
        />
        <span className="relative grid size-14 place-items-center rounded-2xl bg-signal text-signal-ink shadow-[0_10px_30px_-8px_color-mix(in_srgb,var(--color-signal)_55%,transparent)]">
          <Gamepad2 className="size-7" />
        </span>
        <div className="relative flex flex-col gap-2">
          <h2 className="text-[1.75rem] leading-tight font-bold tracking-tight text-paper">{t("Try Big Picture")}</h2>
        </div>
        <div className="relative flex items-center gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => {
              close();
              openBigPicture();
            }}
            className="h-11 rounded-xl bg-signal px-7 text-[0.9375rem] font-bold text-signal-ink transition-shadow hover:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_12px_30px_-8px_color-mix(in_srgb,var(--color-signal)_60%,transparent)] focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-signal)_25%,transparent)] focus-visible:outline-none"
          >
            {t("Try it")}
          </button>
          <button
            type="button"
            onClick={close}
            className="h-11 rounded-xl px-5 text-[0.9375rem] font-medium text-mist hover:bg-white/[0.06] hover:text-paper"
          >
            {t("Not now")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("big-picture-intro", BigPictureIntro);
