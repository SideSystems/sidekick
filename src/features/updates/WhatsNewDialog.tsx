import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { SideKickLogo } from "@/components/SideKickLogo";
import { useOnboarding } from "@/features/onboarding/onboarding";
import { ReleaseNotes } from "./ReleaseNotes";
import { checkWhatsNew, closeWhatsNew, useWhatsNew } from "./whatsNew";
import { t } from "@/i18n";

/** After an update: what changed, from the release notes. Closes on the button, Enter, Escape or a click outside. */
export function WhatsNewDialog() {
  const releases = useWhatsNew((s) => s.releases);
  // The setup tour goes first; the notes wait behind it.
  const touring = useOnboarding((s) => s.open);

  useEffect(() => void checkWhatsNew(), []);
  useEffect(() => {
    if (!releases || touring) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter") closeWhatsNew();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [releases, touring]);

  if (!releases || touring) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("What's new")}
      onClick={closeWhatsNew}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[80vh] w-[560px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)]"
      >
        <header className="flex flex-col gap-3 px-6 pt-6 pb-4">
          <SideKickLogo height={16} className="text-paper" />
          <div>
            <p className="text-[0.6875rem] font-semibold tracking-[0.08em] text-signal uppercase">
              {t("Updated to")} {releases[0]?.version}
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-paper">{t("What's new")}</h2>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-2" data-selectable>
          {releases.map((release) => (
            <section key={release.version} className="border-t border-seam py-4 first:border-t-0 first:pt-0">
              <ReleaseNotes notes={release.notes} version={releases.length > 1 ? release.version : undefined} />
            </section>
          ))}
        </div>

        <footer className="flex justify-end border-t border-seam px-6 py-3.5">
          <Button variant="primary" onClick={closeWhatsNew} className="px-6">
            {t("Got it")}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
