import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { SideKickLogo } from "@/components/SideKickLogo";
import { LANGUAGES, systemLanguage, type Language } from "@/i18n";
import { checkLanguageDialog, chooseLanguage, useLanguageDialog } from "./languageChoice";

/** What each language says about itself: the question has to read in either, since it is asked before one is chosen. */
const GREETING: Record<Language, string> = { en: "Choose your language", cs: "Vyber si jazyk" };
const LATER: Record<Language, string> = { en: "You can change it later in the account menu.", cs: "Později to změníš v nabídce účtu." };

/** Asked once, after the update that brought the languages: English or Čeština. The one the system uses is marked. */
export function LanguageDialog() {
  const open = useLanguageDialog((s) => s.open);
  useEffect(() => void checkLanguageDialog(), []);
  if (!open) return null;
  const suggested = systemLanguage();
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="language-dialog-title"
      className="fixed inset-0 z-[210] flex items-center justify-center bg-ink/80 backdrop-blur-sm motion-safe:animate-[fade-in_180ms_var(--ease-out-quick)]"
    >
      <div className="flex w-[420px] max-w-[92vw] flex-col gap-5 rounded-2xl border border-seam-strong bg-graphite p-6 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_200ms_var(--ease-out-quick)]">
        <div className="flex flex-col gap-3">
          <SideKickLogo height={14} className="text-paper" />
          <h2 id="language-dialog-title" className="text-xl font-semibold tracking-tight text-paper">
            {GREETING.en} · {GREETING.cs}
          </h2>
        </div>
        <div className="flex flex-col gap-2">
          {LANGUAGES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => chooseLanguage(value)}
              autoFocus={value === suggested}
              className={cn(
                "flex h-12 items-center justify-between rounded-xl px-4 text-[0.9375rem] font-semibold transition-colors",
                value === suggested
                  ? "bg-signal text-signal-ink hover:bg-signal-hover"
                  : "bg-raised text-paper ring-1 ring-white/[0.05] hover:bg-hover",
              )}
            >
              {label}
              <span className="text-2xs font-medium opacity-70">{value.toUpperCase()}</span>
            </button>
          ))}
        </div>
        <p className="text-2xs leading-snug text-fog">
          {LATER.en}
          <br />
          {LATER.cs}
        </p>
      </div>
    </div>,
    document.body,
  );
}
