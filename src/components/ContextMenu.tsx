import { useEffect, useRef, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";

const WIDTH = 240;

export interface ContextMenuItem {
  label: string;
  icon: ComponentType<{ className?: string }>;
  iconClassName?: string;
  onSelect(): void;
}

/** A right-click menu at the pointer. Closes on a pick, a click elsewhere, Escape, the wheel, or when the window loses focus. */
export function ContextMenu({
  at,
  title,
  items,
  onClose,
}: {
  at: { x: number; y: number };
  title: string;
  items: ContextMenuItem[];
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => !ref.current?.contains(event.target as Node) && onClose();
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onClose, { passive: true });
    window.addEventListener("blur", onClose);
    ref.current?.querySelector("button")?.focus();
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const height = items.length * 34 + 42;
  // On the body: the lists it opens from clip what overflows them.
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      data-context-menu
      style={{
        left: Math.min(at.x, window.innerWidth - WIDTH - 8),
        top: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
        width: WIDTH,
      }}
      // React events bubble out of a portal: keep them from the drag, click and key handlers of what was right-clicked.
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onAuxClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      onContextMenu={(event) => (event.preventDefault(), event.stopPropagation())}
      className="fixed z-50 rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      <p className="truncate px-2.5 pt-1 pb-0.5 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{title}</p>
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className="flex h-[34px] w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-mist hover:bg-hover hover:text-paper"
        >
          <item.icon className={cn("size-3.5 shrink-0", item.iconClassName)} />
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>,
    // In fullscreen only what is inside the fullscreen element shows.
    document.fullscreenElement ?? document.body,
  );
}
