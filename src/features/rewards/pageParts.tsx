import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

export function PageHeader({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 [[data-bp]_&]:gap-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-signal-soft text-signal [&>svg]:size-5 [[data-bp]_&]:size-14 [[data-bp]_&]:rounded-2xl [[data-bp]_&]:[&>svg]:size-7">
          {icon}
        </span>
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper [[data-bp]_&]:text-4xl [[data-bp]_&]:font-bold [[data-bp]_&]:tracking-[-0.03em]">
            {t(title)}
          </h1>
          {subtitle && <p className="mt-0.5 text-xs text-fog [[data-bp]_&]:mt-1 [[data-bp]_&]:text-base">{t(subtitle)}</p>}
        </div>
      </div>
      {children}
    </header>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange(value: NoInfer<T>): void;
  options: ReadonlyArray<readonly [NoInfer<T>, string]>;
}) {
  return (
    <div
      role="tablist"
      className="flex gap-1 rounded-xl bg-ink/60 p-1 ring-1 ring-white/[0.04] [[data-bp]_&]:gap-2.5 [[data-bp]_&]:bg-transparent [[data-bp]_&]:ring-0"
    >
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn(
            "rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors duration-150 [[data-bp]_&]:rounded-full [[data-bp]_&]:px-6 [[data-bp]_&]:py-2.5 [[data-bp]_&]:text-base [[data-bp]_&]:font-bold",
            value === id
              ? `bg-raised text-paper shadow-sm ring-1 ring-white/[0.06] [[data-bp]_&]:bg-signal [[data-bp]_&]:text-signal-ink [[data-bp]_&]:shadow-none [[data-bp]_&]:ring-0`
              : "text-fog hover:text-paper [[data-bp]_&]:bg-raised",
          )}
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}
