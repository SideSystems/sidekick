import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** The scrolling page every Big Picture screen sits in: no card around it, room for the focus ring. */
export function BigPicturePage({ children }: { children: ReactNode }) {
  return <div className="h-full overflow-y-auto px-10 pb-10 [scrollbar-width:none]">{children}</div>;
}

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-6 pt-1 pb-6">
      <div>
        <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-paper">{t(title)}</h1>
        {subtitle && <p className="mt-1 text-base text-fog">{typeof subtitle === "string" ? t(subtitle) : subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

/** A row of big pill buttons that switch what is shown below (tabs, languages). */
export function Pills<T extends string | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange(value: T): void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2.5 p-1">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value ?? "all"}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-full px-6 py-2.5 text-base font-bold ring-1 ring-white/[0.06]",
              selected ? "bg-signal text-signal-ink" : "bg-raised text-mist hover:text-paper",
            )}
          >
            {t(option.label)}
          </button>
        );
      })}
    </div>
  );
}

export function Shelf({
  title,
  count,
  more,
  columns = "grid-cols-5",
  children,
}: {
  title: string;
  count?: number;
  more?: { href: string; label: string };
  columns?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-baseline gap-3 font-display text-2xl font-semibold tracking-[-0.02em] text-paper">
          {t(title)}
          {count !== undefined && <span className="font-mono text-base font-normal text-fog tabular">{count}</span>}
        </h2>
        {more && (
          <Link href={more.href} className="rounded-lg px-3 py-1.5 text-sm font-medium text-mist hover:text-paper">
            {t(more.label)}
          </Link>
        )}
      </div>
      {/* Room around the tiles for the focus ring and the lift, which the shelf must not clip. */}
      <div className={cn("-m-3 grid gap-x-5 gap-y-7 p-3", columns)}>{children}</div>
    </section>
  );
}
