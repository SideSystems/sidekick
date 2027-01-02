/** The small parts of the dashboard's forms. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

export const INPUT =
  "h-9 w-full min-w-0 rounded-xl bg-raised px-3 text-[0.8125rem] text-paper outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-fog hover:bg-hover focus:bg-hover focus:ring-2 focus:ring-signal-line";
export const AREA = `${INPUT} h-auto min-h-20 resize-y py-2 leading-relaxed`;
/** A square button with an icon only. */
export const SQUARE =
  "grid size-9 shrink-0 place-items-center rounded-xl text-fog transition-colors duration-150 hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-40";

export function Heading({ children, aside, className }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <h2 className={cn("flex items-center justify-between gap-2 px-2.5 text-[0.8125rem] font-semibold text-paper", className)}>
      {children}
      {aside && <span className="text-2xs font-normal text-fog tabular">{aside}</span>}
    </h2>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs text-mist">
      {label}
      {children}
      {error ? (
        <span className="text-2xs text-alert">{error}</span>
      ) : (
        hint && <span className="text-2xs leading-snug text-fog">{hint}</span>
      )}
    </label>
  );
}

/** A dialog over the whole window. Escape, a click outside and its cross close it. */
export function Modal({
  title,
  onClose,
  className,
  children,
}: {
  title: string;
  onClose(): void;
  className?: string;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // While it is drawn for the first time: a field with autoFocus takes the focus before any effect runs.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const field = document.activeElement as HTMLElement | null;
    // Remembered, as StrictMode runs this twice and the focus is back outside by then.
    first.current ??= card.current?.contains(field) ? field : card.current;
    first.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
      } else if (event.key === "Tab" && card.current) {
        const stops = [...card.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, [tabindex='0']")];
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        const now = document.activeElement;
        if (now !== edge && now !== card.current && card.current.contains(now)) return;
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.();
    };
  }, [before]);
  return createPortal(
    <div
      data-escape-layer
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 motion-safe:animate-[fade-in_180ms_ease-out]"
    >
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          "flex max-h-[86vh] w-[460px] max-w-[94vw] flex-col gap-4 rounded-3xl bg-graphite p-5 shadow-[var(--shadow-pop)] outline-none motion-safe:animate-[pop-in_200ms_var(--ease-out-quick)]",
          className,
        )}
      >
        <header className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-paper">{title}</h2>
          <button type="button" aria-label={t("Close")} onClick={onClose} className={SQUARE}>
            <X className="size-4" />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
