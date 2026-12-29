import { cn } from "@/lib/cn";

/** An on/off switch. Goes inside a <label> with text, which names it. */
export function Switch(props: { checked: boolean; onChange(checked: boolean): void; small?: boolean; disabled?: boolean }) {
  const { checked, onChange, small = false, disabled } = props;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative shrink-0 rounded-full transition-colors duration-150",
        small ? "h-4 w-7" : "h-5 w-9",
        checked ? "bg-signal" : "bg-seam-strong",
      )}
    >
      <span
        className={cn(
          "absolute top-[3px] left-[3px] rounded-full shadow-sm transition-transform duration-150 ease-out-quick",
          small ? "size-2.5" : "size-3.5",
          checked ? cn(small ? "translate-x-3" : "translate-x-4", "bg-signal-ink") : "bg-mist",
        )}
      />
    </button>
  );
}
