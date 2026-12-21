import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { SideKickLogo } from "@/components/SideKickLogo";
import { cn } from "@/lib/cn";
import { chooseClose, useCloseDialog } from "./windowState";
import { t } from "@/i18n";

/**
 * What the window's close button asks when the setting says "ask": quit for real, or keep running in the tray. The choice can be
 * remembered, and is always changeable in Settings. Escape, the Cancel button or a click outside leave the window open.
 */
export function CloseDialog() {
  const open = useCloseDialog((s) => s.open);
  const [remember, setRemember] = useState(false);
  const cancel = () => useCloseDialog.setState({ open: false });

  useEffect(() => {
    if (!open) return;
    setRemember(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="close-dialog-title"
      onClick={cancel}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[fade-in_180ms_var(--ease-out-quick)]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex w-[440px] max-w-[92vw] flex-col gap-5 rounded-2xl border border-seam-strong bg-graphite p-6 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_200ms_var(--ease-out-quick)]"
      >
        <div className="flex flex-col gap-3">
          <SideKickLogo height={14} className="text-paper" />
          <h2 id="close-dialog-title" className="text-xl font-semibold tracking-tight text-paper">
            {t("Close SideKick?")}
          </h2>
          <p className="text-[0.8125rem] leading-relaxed text-mist">
            {t(
              "Quit the app, or hide it in the tray, where go-live alerts still reach you. Streams stop playing while it is hidden, so it uses almost nothing.",
            )}
          </p>
        </div>

        <label className="flex items-center justify-between gap-4 rounded-xl bg-raised/50 px-4 py-3 ring-1 ring-white/[0.05] text-[0.8125rem] text-mist">
          <span className="flex min-w-0 flex-col gap-0.5">
            {t("Remember my choice")}
            <span className="text-2xs leading-snug text-fog">{t("You can change it any time in Settings, General")}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={remember}
            onClick={() => setRemember(!remember)}
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150",
              remember ? "bg-signal" : "bg-seam-strong",
            )}
          >
            <span
              className={cn(
                "absolute top-[3px] left-[3px] size-3.5 rounded-full shadow-sm transition-transform duration-150 ease-out-quick",
                remember ? "translate-x-4 bg-signal-ink" : "bg-mist",
              )}
            />
          </button>
        </label>

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={cancel}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => void chooseClose("quit", remember)}>{t("Quit")}</Button>
          <Button variant="primary" className="px-5" onClick={() => void chooseClose("tray", remember)} autoFocus>
            {t("Hide to tray")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
