import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** Empty and error states: say what happened and what to do next. */
export function Notice({
  title,
  children,
  action,
  tone = "neutral",
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "error";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-2 rounded-lg border bg-graphite p-5",
        tone === "error" ? "border-alert/25" : "border-seam",
        className,
      )}
    >
      <p className={cn("text-sm font-semibold", tone === "error" ? "text-alert" : "text-paper")}>{t(title)}</p>
      {children && <div className="max-w-prose text-[0.8125rem] text-fog">{children}</div>}
      {action}
    </div>
  );
}

export function SectionLabel({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold tracking-[-0.01em] text-paper">
      {children}
      {count !== undefined && <span className="rounded-full bg-raised px-1.5 py-px font-mono text-2xs tabular text-mist">{count}</span>}
    </h2>
  );
}
