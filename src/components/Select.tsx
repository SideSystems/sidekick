import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check } from "@/components/animate-ui/icons/check";
import { ChevronDown } from "@/components/animate-ui/icons/chevron-down";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

export interface SelectOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Plain text for type-to-select, when `label` isn't a string. */
  text?: string;
}

/** Space kept between the list and the window edge. */
const EDGE_PX = 8;
const GAP_PX = 6;
const MAX_LIST_PX = 280;

interface Placement {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  above: boolean;
}

/**
 * Dropdown in the app's style, replacing the native <select>. The list
 * renders over everything (it isn't clipped by scrolling panels), opens
 * upward when there's no room below, and works by keyboard: arrows,
 * Home/End, Enter or Space, Esc, and typing to jump to an option.
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: readonly SelectOption<T>[];
  onChange(value: NoInfer<T>): void;
  /** Accessible name (there's no visible label inside). */
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];

  const place = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - GAP_PX - EDGE_PX;
    const aboveSpace = rect.top - GAP_PX - EDGE_PX;
    const wanted = Math.min(MAX_LIST_PX, options.length * 32 + 8);
    const above = below < wanted && aboveSpace > below;
    const width = Math.max(rect.width, 140);
    setPlacement({
      left: Math.min(Math.max(EDGE_PX, rect.right - width), window.innerWidth - width - EDGE_PX),
      top: above ? rect.top - GAP_PX : rect.bottom + GAP_PX,
      width,
      maxHeight: Math.min(MAX_LIST_PX, above ? aboveSpace : below),
      above,
    });
  };

  const openList = () => {
    setActive(selectedIndex);
    place();
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const choose = (index: number) => {
    const option = options[index];
    close();
    if (option && option.value !== value) onChange(option.value);
  };

  // Focus the list and show the chosen option.
  useLayoutEffect(() => {
    if (!open) return;
    listRef.current?.focus({ preventScroll: true });
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open]);
  // Close on an outside click; follow the trigger when something scrolls.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!listRef.current?.contains(target) && !triggerRef.current?.contains(target)) close(false);
    };
    const onScroll = (event: Event) => {
      if (!listRef.current?.contains(event.target as Node)) place();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  });

  const moveTo = (index: number) => {
    const next = Math.min(options.length - 1, Math.max(0, index));
    setActive(next);
    listRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openList();
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Esc closes the list, not the dialog around it.
    event.stopPropagation();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        moveTo(active + 1);
        return;
      case "ArrowUp":
        event.preventDefault();
        moveTo(active - 1);
        return;
      case "Home":
      case "PageUp":
        event.preventDefault();
        moveTo(0);
        return;
      case "End":
      case "PageDown":
        event.preventDefault();
        moveTo(options.length - 1);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(active);
        return;
      case "Escape":
        event.preventDefault();
        close();
        return;
      case "Tab":
        close(false);
        return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = performance.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase(), at: now };
      const match = options.findIndex((o) => textOf(o).toLowerCase().startsWith(typed.current.text));
      if (match >= 0) moveTo(match);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={label}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          "group/select inline-flex h-8 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-ink pr-2 pl-2.5 text-xs text-paper outline-none",
          "transition-[border-color,background-color] duration-150 hover:bg-raised focus-visible:border-signal-line",
          open ? "border-signal-line bg-raised" : "border-seam",
          className,
        )}
      >
        <span className="truncate">{typeof selected?.label === "string" ? t(selected.label) : selected?.label}</span>
        <ChevronDown
          animateOnHover
          animateOnTap
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-fog transition-[rotate,color] duration-200 ease-[var(--ease-out-quick)] group-hover/select:text-paper",
            open && "rotate-180 text-signal group-hover/select:text-signal",
          )}
        />
      </button>
      {open &&
        placement &&
        createPortal(
          <div
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            data-escape-layer
            tabIndex={-1}
            aria-label={label}
            aria-activedescendant={`${id}-${active}`}
            onKeyDown={onListKeyDown}
            style={{
              left: placement.left,
              width: placement.width,
              maxHeight: placement.maxHeight,
              ...(placement.above ? { bottom: window.innerHeight - placement.top } : { top: placement.top }),
            }}
            className={cn(
              "fixed z-[70] overflow-y-auto rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] outline-none",
              placement.above
                ? "origin-bottom motion-safe:animate-[select-up_150ms_var(--ease-out-quick)]"
                : "origin-top motion-safe:animate-[select-down_150ms_var(--ease-out-quick)]",
            )}
          >
            {options.map((option, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={String(option.value)}
                  id={`${id}-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={isSelected}
                  onPointerMove={() => active !== index && setActive(index)}
                  onClick={() => choose(index)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors duration-100",
                    index === active ? "bg-hover text-paper" : "text-mist",
                    isSelected && "font-semibold text-paper",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{typeof option.label === "string" ? t(option.label) : option.label}</span>
                  <Check
                    animateOnHover
                    animateOnTap
                    className={cn("size-3.5 shrink-0 text-signal transition-opacity", isSelected ? "opacity-100" : "opacity-0")}
                  />
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

function textOf(option: SelectOption<string | number>): string {
  return option.text ?? (typeof option.label === "string" ? option.label : String(option.value));
}
