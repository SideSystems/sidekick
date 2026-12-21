import { createContext, useCallback, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { ArrowRight } from "@/components/animate-ui/icons/arrow-right";
import { X } from "@/components/animate-ui/icons/x";
import { Button } from "@/components/Button";
import { SideKickLogo } from "@/components/SideKickLogo";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** One step of a full-screen wizard: words and controls on the left, a picture of them on the right. */
export interface WizardStep {
  id: string;
  label: string;
  eyebrow: string;
  /** The headline, with the word in the middle lit in green. */
  title: [before: string, accent: string, after: string];
  text: string;
  controls?: ReactNode;
  /** Pinned to the bottom of the text column. */
  footer?: ReactNode;
  stage?: ReactNode;
  /** Centre the picture instead of letting it fill the column. */
  center?: boolean;
  /** False keeps Continue (and the → key) locked until the step is done. Default true. */
  canNext?: boolean;
  /** The step moves on by itself or through its own buttons: no Continue. */
  hideNext?: boolean;
  nextLabel?: string;
}

const TEAR_MS = 240;

interface WizardApi {
  /** Plays the leaving animation, then calls the wizard's `onClose`. */
  finish(): void;
  next(): void;
}

const WizardContext = createContext<WizardApi>({ finish: () => {}, next: () => {} });

/** For a step's own buttons: move on, or close the wizard. */
export function useWizard(): WizardApi {
  return useContext(WizardContext);
}

/**
 * The frame of SideKick's full-screen wizards (the first-run tour, the SideKick Partner wizard): a progress bar of the steps,
 * the step's words on the left and its picture on the right, sliding in the direction of travel. The parent owns the steps and the
 * index, so steps may come and go while it is open.
 */
export function WizardShell({
  steps,
  index,
  onIndex,
  onClose,
  label,
  doneLabel,
  skipLabel = t("Skip tour"),
  freeNav = true,
}: {
  steps: readonly WizardStep[];
  index: number;
  onIndex(index: number): void;
  onClose(): void;
  label: string;
  doneLabel: string;
  skipLabel?: string;
  /** The progress bar can jump ahead. Off for wizards whose steps must be done in order. */
  freeNav?: boolean;
}) {
  const [dx, setDx] = useState(24);
  const [leaving, setLeaving] = useState(false);
  const step = steps[index] as WizardStep;
  const last = index === steps.length - 1;
  const canNext = step.canNext !== false;

  const finish = useCallback(() => {
    setLeaving(true);
    setTimeout(onClose, TEAR_MS);
  }, [onClose]);
  const go = useCallback(
    (to: number) => {
      const next = Math.min(steps.length - 1, Math.max(0, to));
      if (next === index) return;
      setDx(next > index ? 24 : -24);
      onIndex(next);
    },
    [steps.length, index, onIndex],
  );
  const next = useCallback(() => (last ? finish() : go(index + 1)), [last, finish, go, index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (leaving || event.defaultPrevented) return;
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (event.key === "Escape" && !document.querySelector("[data-escape-layer]")) {
        event.stopPropagation();
        finish();
      } else if (!typing && event.key === "ArrowRight" && canNext && !step.hideNext) go(index + 1);
      else if (!typing && event.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, leaving, finish, go, canNext, step.hideNext]);

  const rise = (i: number): CSSProperties => ({ animationDelay: `${40 + i * 60}ms` });
  const RISE = "motion-safe:animate-[wiz-in_520ms_var(--ease-out-quick)_both]";

  return createPortal(
    <WizardContext.Provider value={{ finish, next }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        // Under the confetti (z 150), over everything else.
        className={cn(
          "fixed inset-0 z-[140] flex items-center justify-center bg-ink/75 p-6 backdrop-blur-md max-md:p-2",
          leaving
            ? "motion-safe:animate-[wiz-fade-out_240ms_ease-in_forwards]"
            : "motion-safe:animate-[fade-in_260ms_var(--ease-out-quick)]",
        )}
      >
        <div
          className={cn(
            "@container relative flex h-[min(820px,100%)] w-[min(1040px,100%)] flex-col overflow-hidden rounded-3xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)]",
            leaving
              ? "motion-safe:animate-[wiz-dialog-out_240ms_ease-in_forwards]"
              : "motion-safe:animate-[wiz-dialog-in_520ms_var(--ease-out-quick)_both]",
          )}
        >
          <div aria-hidden className="pointer-events-none absolute -top-40 -right-32 size-[520px] rounded-full bg-signal/[0.07] blur-3xl" />

          <header className="relative flex items-center gap-5 px-7 pt-5 pb-1 @max-2xl:px-4">
            <SideKickLogo height={14} className="shrink-0 text-paper" />
            <ol className="flex min-w-0 flex-1 gap-1.5" aria-label={t("Steps")}>
              {steps.map((s, i) => (
                <li key={s.id} className="min-w-0 flex-1 motion-safe:animate-[fade-in_300ms_var(--ease-out-quick)]">
                  <button
                    type="button"
                    onClick={() => go(i)}
                    disabled={!freeNav && i > index}
                    aria-label={t("{label}, step {v2} of {length}", { label: s.label, v2: i + 1, length: steps.length })}
                    aria-current={i === index ? "step" : undefined}
                    className="group flex w-full flex-col gap-1.5 py-1.5 text-left disabled:cursor-default"
                  >
                    <span className="block h-1 overflow-hidden rounded-full bg-seam-strong">
                      <span
                        className={cn(
                          "block h-full origin-left rounded-full bg-signal transition-[transform,box-shadow] duration-500 ease-out-quick",
                          i <= index ? "scale-x-100" : "scale-x-0",
                          i === index && "shadow-[0_0_10px_color-mix(in_srgb,var(--color-signal)_70%,transparent)]",
                        )}
                      />
                    </span>
                    <span
                      className={cn(
                        "truncate text-2xs font-medium transition-colors duration-300 @max-2xl:hidden",
                        i === index ? "text-paper" : i < index ? "text-mist" : "text-fog group-hover:text-mist",
                      )}
                    >
                      {t(s.label)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={finish}
              aria-label={skipLabel}
              title={t("Skip (Esc)")}
              className="-mr-1 shrink-0 rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
            >
              <X animateOnHover animateOnTap className="size-4" />
            </button>
          </header>

          <div className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)] @max-3xl:grid-cols-1">
            <section
              key={step.id}
              style={{ "--wiz-dx": `${dx}px` } as CSSProperties}
              className={cn(
                "flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-8 pt-6 pb-4 @max-2xl:px-4",
                step.center && "justify-center",
              )}
            >
              <div className={cn("flex flex-col gap-3", RISE)} style={rise(0)}>
                <p className="text-[0.6875rem] font-semibold tracking-[0.1em] text-signal uppercase">{t(step.eyebrow)}</p>
                <h2 className="font-display text-[2.375rem] leading-[1.04] font-semibold tracking-[-0.04em] text-balance text-paper @max-2xl:text-3xl">
                  {t(step.title[0])}
                  <span className="text-signal">{t(step.title[1])}</span>
                  {t(step.title[2])}
                </h2>
                <p className="max-w-[46ch] text-[0.8125rem] leading-relaxed text-mist">{t(step.text)}</p>
              </div>
              {step.footer && (
                <div className={cn("mt-auto pt-1", RISE)} style={rise(3)}>
                  {step.footer}
                </div>
              )}
              {step.controls && (
                <div className={RISE} style={rise(2)}>
                  {step.controls}
                </div>
              )}
            </section>

            <aside className="relative flex min-h-0 items-center justify-center overflow-hidden border-l border-seam bg-ink/50 p-7 @max-3xl:hidden">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_20%,color-mix(in_srgb,var(--color-signal)_9%,transparent),transparent)]"
              />
              <div
                key={step.id}
                className="relative flex w-full max-w-[430px] items-center justify-center motion-safe:animate-[wiz-stage-in_620ms_var(--ease-out-quick)_90ms_both]"
              >
                {step.stage}
              </div>
            </aside>
          </div>

          <footer className="relative flex items-center gap-3 border-t border-seam px-7 py-3.5 @max-2xl:px-4">
            <span className="font-mono text-2xs text-fog tabular-nums">
              {String(index + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
            </span>
            <span className="flex-1" />
            {!last && (
              <Button variant="ghost" onClick={finish}>
                {skipLabel}
              </Button>
            )}
            {index > 0 && (
              <Button onClick={() => go(index - 1)}>
                <ArrowLeft animateOnHover animateOnTap className="size-3.5" />
                {t("Back")}
              </Button>
            )}
            {!step.hideNext && (
              <Button variant="primary" className="min-w-36 px-5" disabled={!canNext} onClick={next} autoFocus>
                {step.nextLabel ?? (last ? doneLabel : t("Continue"))}
                {!last && <ArrowRight animateOnHover animateOnTap className="size-3.5" />}
              </Button>
            )}
          </footer>
        </div>
      </div>
    </WizardContext.Provider>,
    document.body,
  );
}
