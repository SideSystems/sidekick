import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** Texts are English here; the card translates them. */
interface TipCardProps {
  /** The small line above the title. */
  eyebrow: string;
  title: string;
  text: string;
  steps: readonly string[];
  /** The step the demo is on, lit. */
  step: number;
  /** A line beside the button. */
  note?: string;
  /** What else the tip leads to, as its main button; "Got it" steps back beside it. */
  action?: { label: string; onClick(): void };
  /** The demo. */
  children: ReactNode;
  onClose(): void;
}

/** The backdrop and the card of a tip: what it is about, its demo, and the steps under it. */
export function TipCard({ eyebrow, title, text, steps, step, note, action, children, onClose }: TipCardProps) {
  const buttons = (
    <div className="flex shrink-0 gap-2 self-end">
      <Button variant={action ? "ghost" : "primary"} onClick={onClose} className="px-6">
        {t("Got it")}
      </Button>
      {action && (
        <Button variant="primary" onClick={action.onClick} className="px-6">
          {t(action.label)}
        </Button>
      )}
    </div>
  );
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-escape-layer
      aria-label={t(title)}
      onClick={onClose}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/75 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative flex max-h-[94vh] w-[640px] max-w-[94vw] flex-col gap-5 overflow-y-auto rounded-3xl bg-graphite p-6 shadow-[0_40px_140px_-20px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)] @[560px]:p-8"
      >
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-signal uppercase">{t(eyebrow)}</p>
          <h2 className="mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-paper">{t(title)}</h2>
          <p className="mt-2 max-w-[58ch] text-[0.875rem] leading-relaxed text-mist">{t(text)}</p>
        </div>
        {children}
        <ol className="grid gap-2 @[560px]:grid-cols-3">
          {steps.map((line, i) => (
            <li
              key={line}
              className={cn(
                "flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[0.8125rem] leading-snug ring-1 transition-[background-color,color,box-shadow] duration-300",
                i === step ? "bg-signal-soft text-paper ring-signal/40" : "bg-raised/40 text-mist ring-white/[0.04]",
              )}
            >
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold transition-colors duration-300",
                  i === step ? "bg-signal text-signal-ink" : "bg-raised text-fog",
                )}
              >
                {i + 1}
              </span>
              {t(line)}
            </li>
          ))}
        </ol>
        {note === undefined ? (
          <div className="flex justify-end border-t border-seam pt-5">{buttons}</div>
        ) : (
          <div className="flex flex-col gap-3 border-t border-seam pt-5 @[560px]:flex-row @[560px]:items-center @[560px]:justify-between">
            <p className="text-xs text-fog">{t(note)}</p>
            {buttons}
          </div>
        )}
      </div>
    </div>
  );
}

/** A tip over the whole window. Escape, a click outside and its button close it. */
export function TipDialog(props: TipCardProps) {
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return createPortal(<TipCard {...props} />, document.body);
}
