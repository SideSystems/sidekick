import { useState } from "react";
import { Check } from "@/components/animate-ui/icons/check";
import { Copy } from "@/components/animate-ui/icons/copy";
import { t } from "@/i18n";

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg border border-seam bg-ink pr-1 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-paper" data-selectable>
        {value}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={t("Copy {label}", { label: label })}
        className="rounded p-1 text-fog hover:bg-hover hover:text-paper"
      >
        {copied ? (
          <Check animateOnHover animateOnTap className="size-3.5 text-signal" />
        ) : (
          <Copy animateOnHover animateOnTap className="size-3.5" />
        )}
      </button>
    </div>
  );
}
