import type { ReactNode } from "react";
import { Search } from "@/components/animate-ui/icons/search";
import { cn } from "@/lib/cn";

/**
 * The top of a list page (Following, Browse): title, a line of figures, tools on the right and a row below. It stays at the
 * top of the panel while the page scrolls, and the content fades out under it.
 */
export function PageHeader({
  title,
  summary,
  tools,
  children,
}: {
  title: string;
  summary?: ReactNode;
  tools?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-10 flex flex-col gap-4 bg-gradient-to-b from-graphite from-80% to-transparent px-8 pt-7 pb-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-display text-[1.625rem] leading-tight font-semibold tracking-[-0.02em] text-paper">{title}</h1>
          {summary && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-fog">{summary}</div>}
        </div>
        {tools && <div className="flex flex-wrap items-center gap-2">{tools}</div>}
      </div>
      {children}
    </header>
  );
}

/** A figure in the header's line: the number bright, the words dim; `live` adds the pulsing dot. */
export function Figure({ value, label, live = false }: { value: ReactNode; label: string; live?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      {live && <span className="size-[7px] rounded-full bg-signal shadow-[0_0_0_3px_var(--color-signal-soft)]" />}
      <b className="font-semibold text-paper tabular">{value}</b>
      {label}
    </span>
  );
}

/** A search box that filters what is already on the page as you type. */
export function FilterField({ value, onChange, placeholder }: { value: string; onChange(value: string): void; placeholder: string }) {
  return (
    <label className="flex h-9 w-60 items-center gap-2 rounded-lg bg-white/[0.045] px-3 text-fog ring-1 ring-white/[0.07] focus-within:ring-signal-line">
      <Search className="size-4 shrink-0" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && value && (e.stopPropagation(), onChange(""))}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[0.8125rem] text-paper outline-none placeholder:text-fog"
      />
    </label>
  );
}

/** Segmented choice: one of a few, each with an optional icon and count. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange(value: T): void;
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode; count?: number }>;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-[10px] bg-black/25 p-[3px] ring-1 ring-white/[0.07]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "flex h-7 grow items-center justify-center gap-1.5 rounded-[7px] px-3 text-[0.8125rem] font-semibold transition-colors duration-150",
            value === option.value
              ? "bg-raised text-paper shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-white/[0.07]"
              : "text-fog hover:text-paper",
          )}
        >
          {option.icon}
          {option.label}
          {option.count !== undefined && <span className="text-2xs font-medium text-fog tabular">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A section title inside the page, with its count. */
export function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex items-baseline gap-2.5 text-[0.9375rem] font-bold text-paper">
      {children}
      {count !== undefined && <span className="text-xs font-medium text-fog tabular">{count}</span>}
    </h2>
  );
}
