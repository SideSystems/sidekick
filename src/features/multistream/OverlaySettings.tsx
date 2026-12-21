import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";
import { Popover } from "@/components/Popover";
import { setOverlayStyle, useMulti } from "./multiStore";
import { t } from "@/i18n";

/**
 * How the chat over the video looks (every stream's alike) and whether the message box under the grid shows. Opened from the toolbar
 * and from each overlay's own bar; `small` is the trigger for that bar.
 */
export function OverlaySettings({ small = false }: { small?: boolean }) {
  const look = useMulti((s) => s.overlayStyle);
  return (
    <Popover
      fixed
      label={t("Chat over the video")}
      className="w-[280px]"
      trigger={(open) => (
        <span
          title={t("Chat over the video")}
          className={cn(
            "flex items-center justify-center transition-colors",
            small ? "rounded p-1 hover:bg-white/10 hover:text-paper" : "size-8 rounded-lg text-mist hover:bg-hover hover:text-paper",
            open && (small ? "bg-white/10 text-paper" : "bg-hover text-paper"),
          )}
        >
          <SlidersHorizontal className={small ? "size-3.5" : "size-4"} />
        </span>
      )}
    >
      {() => (
        <div className="flex flex-col gap-1 p-1.5">
          <p className="px-2.5 pt-1.5 pb-1 text-2xs font-semibold tracking-wide text-fog uppercase">{t("Chat over the video")}</p>
          <Row label={t("Message background")} value={`${Math.round(look.background * 100)} %`}>
            <Range
              value={Math.round(look.background * 100)}
              min={0}
              max={100}
              step={5}
              onChange={(v) => setOverlayStyle({ background: v / 100 })}
            />
          </Row>
          <Row label={t("Lines")} value={String(look.lines)}>
            <Range value={look.lines} min={1} max={20} step={1} onChange={(lines) => setOverlayStyle({ lines })} />
          </Row>
          <Row label={t("Text size")}>
            <Choice
              value={look.size}
              onChange={(size) => setOverlayStyle({ size })}
              options={[
                { value: "small", label: "A", className: "text-[0.6875rem]" },
                { value: "medium", label: "A", className: "text-[0.8125rem]" },
                { value: "large", label: "A", className: "text-[0.9375rem]" },
              ]}
            />
          </Row>
          <Row label={t("Messages stay")}>
            <Choice
              value={String(look.seconds)}
              onChange={(seconds) => setOverlayStyle({ seconds: Number(seconds) })}
              options={[
                { value: "15", label: "15 s" },
                { value: "30", label: "30 s" },
                { value: "60", label: "60 s" },
                { value: "0", label: "∞", hint: t("The last lines stay until newer messages push them out") },
              ]}
            />
          </Row>
          <div className="mx-2.5 my-1 h-px bg-seam" />
          <SwitchRow label={t("Message box under the streams")} on={look.input} onChange={(input) => setOverlayStyle({ input })} />
        </div>
      )}
    </Popover>
  );
}

function Row({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg px-2.5 py-2">
      <div className="flex items-center justify-between text-xs text-mist">
        {label}
        {value && <span className="text-2xs text-fog tabular">{value}</span>}
      </div>
      {children}
    </div>
  );
}

function Range({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange(value: number): void;
}) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-signal"
    />
  );
}

function Choice<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; className?: string; hint?: string }[];
  onChange(value: T): void;
}) {
  return (
    <div role="radiogroup" className="flex rounded-lg bg-ink p-0.5 ring-1 ring-white/[0.05]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-7 flex-1 items-center justify-center rounded-md text-xs font-semibold transition-colors",
            value === o.value ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
            o.className,
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SwitchRow({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs text-mist transition-colors hover:bg-hover"
    >
      {label}
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150", on ? "bg-signal" : "bg-seam-strong")}>
        <span
          className={cn(
            "absolute top-[3px] left-[3px] size-3.5 rounded-full shadow-sm transition-transform duration-150 ease-out-quick",
            on ? "translate-x-4 bg-signal-ink" : "bg-mist",
          )}
        />
      </span>
    </button>
  );
}
