import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { ErrorScene } from "@/components/ErrorScene";
import type { SceneKind } from "@/lib/errorScenes";
import { Section } from "./controls";
import { t } from "@/i18n";

const PREVIEWS: ReadonlyArray<{ kind: SceneKind; title: string; hint: string; text: string }> = [
  {
    kind: "crash",
    get title() {
      return t("Crash page");
    },
    get hint() {
      return t("What a crash or a failed start looks like");
    },
    get text() {
      return t("The app hit an unexpected error and logged it. If it keeps happening, send the report to the developer.");
    },
  },
  {
    kind: "not-found",
    title: "Not-found page",
    hint: "A channel or a video that does not exist",
    text: "No channel called “test”. Check the spelling, or search with Ctrl+K.",
  },
];

/** Throws while drawing, which is how a real crash starts. */
function Bomb(): never {
  throw new Error("Test crash from Settings → Advanced");
}

/** A page of its own over everything, so it can be looked at; the button or Escape closes it. */
function Preview({ kind, text, onClose }: { kind: SceneKind; text: string; onClose(): void }) {
  // Another picture and headline each time it is opened.
  const [round, setRound] = useState(0);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-label={t("Error page preview")} className="fixed inset-0 z-[70] bg-ink">
      <ErrorScene
        key={round}
        kind={kind}
        action={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setRound((r) => r + 1)}>
              {t("Another one")}
            </Button>
            <Button size="sm" variant="primary" onClick={onClose}>
              {t("Close preview")}
            </Button>
          </div>
        }
      >
        {t(text)}
      </ErrorScene>
    </div>,
    document.body,
  );
}

/** Advanced → Error pages: look at the pages for a crash and for something that is not there, or crash the app on purpose. */
export function ErrorPagesSection() {
  const [open, setOpen] = useState<(typeof PREVIEWS)[number] | null>(null);
  const [crash, setCrash] = useState(false);
  return (
    <Section title={t("Error pages")}>
      <p className="text-xs text-fog">{t("Opens the pages as they look when something goes wrong. Nothing is logged or sent.")}</p>
      <ul className="flex flex-col gap-3">
        {PREVIEWS.map((p) => (
          <li key={p.kind} className="flex items-center justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist @max-2xl:flex-wrap">
            <span className="flex min-w-0 flex-col gap-0.5">
              {p.title}
              <span className="text-2xs text-fog">{t(p.hint)}</span>
            </span>
            <Button size="sm" onClick={() => setOpen(p)}>
              {t("Preview")}
            </Button>
          </li>
        ))}
        <li className="flex items-center justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist @max-2xl:flex-wrap">
          <span className="flex min-w-0 flex-col gap-0.5">
            {t("Real crash")}
            <span className="text-2xs text-fog">
              {t("Makes the app crash on purpose, to test the page and the report. Try again brings it back.")}
            </span>
          </span>
          <Button size="sm" onClick={() => setCrash(true)}>
            {t("Crash the app")}
          </Button>
        </li>
      </ul>
      {open && <Preview kind={open.kind} text={open.text} onClose={() => setOpen(null)} />}
      {crash && <Bomb />}
    </Section>
  );
}
