import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A button with a panel that drops below it (top bar menus). Closes on an
 * outside click or Esc. `trigger` gets the open state to style itself.
 */
export function Popover({
  trigger,
  label,
  children,
  className,
  onOpenChange,
  fixed = false,
}: {
  fixed?: boolean;
  trigger: (open: boolean) => ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  className?: string;
  onOpenChange?(open: boolean): void;
}) {
  const [open, setOpenState] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }); // re-subscribes each render so `close` sees the latest onOpenChange

  // `fixed`: placed against the window under the trigger and clamped into it, so a narrow or clipping parent cannot cut the panel.
  const [spot, setSpot] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !fixed) return;
    const rect = rootRef.current?.getBoundingClientRect();
    const panelWidth = panelRef.current?.offsetWidth ?? 288;
    const panelHeight = panelRef.current?.offsetHeight ?? 0;
    if (!rect) return;
    // No room under the trigger (one low in the window): above it instead.
    const below = rect.bottom + 8;
    const top = below + panelHeight > window.innerHeight - 8 && rect.top - 8 - panelHeight >= 8 ? rect.top - 8 - panelHeight : below;
    setSpot({ top, left: Math.max(8, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 8)) });
  }, [open, fixed]);

  return (
    <div ref={rootRef} className="relative">
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
        {trigger(open)}
      </button>
      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          style={
            fixed
              ? { top: spot?.top, left: spot?.left, maxWidth: "calc(100vw - 16px)", visibility: spot ? "visible" : "hidden" }
              : undefined
          }
          className={cn(
            "z-50 overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]",
            fixed ? "fixed origin-top" : "absolute top-full right-0 mt-2 origin-top-right",
            className,
          )}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

/** The squared icon button look used in the top bar. */
export function barButtonClass(open: boolean): string {
  return cn(
    "relative flex size-9 items-center justify-center rounded-lg ring-1 transition-colors duration-150",
    open ? "bg-raised text-paper ring-signal-line" : "bg-graphite text-mist ring-white/[0.05] hover:bg-raised hover:text-paper",
  );
}
