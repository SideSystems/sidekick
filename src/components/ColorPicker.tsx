import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pipette } from "lucide-react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import { t } from "@/i18n";
import { Popover } from "./Popover";

/** Chromium's screen colour picker; WebKit on Linux has none. */
type EyeDropperApi = new () => { open(): Promise<{ sRGBHex: string }> };
const EyeDropper = (globalThis as { EyeDropper?: EyeDropperApi }).EyeDropper;

/** `trigger` opens a colour field, a hue bar, a hex box and the eyedropper. `value` is `#rrggbb`. */
export function ColorPicker({
  label,
  value,
  onChange,
  trigger,
}: {
  label: string;
  value: string;
  onChange(color: string): void;
  trigger: ReactNode;
}) {
  return (
    <Popover fixed label={label} trigger={() => trigger} className="w-60 rounded-2xl border-0 bg-raised p-3">
      {() => <Panel value={value} onChange={onChange} />}
    </Popover>
  );
}

function Panel({ value, onChange }: { value: string; onChange(color: string): void }) {
  // Its own copy, so the handle stays under the mouse however long the page takes to draw the colour.
  const [color, setColor] = useState(value);
  const latest = useRef(onChange);
  /** `#rgb` from the field, written out. It may be half of a longer code, so it waits until the field is left. */
  const short = useRef<string | null>(null);
  const waiting = useRef<{ color: string; frame: number } | null>(null);
  useEffect(() => {
    latest.current = onChange;
  });
  const send = () => {
    const now = waiting.current;
    waiting.current = null;
    if (now) latest.current(now.color);
  };
  // A mouse moves several times within a frame, and each change draws the whole page: only the last one counts.
  const pick = (next: string) => {
    short.current = null;
    setColor(next);
    if (waiting.current) waiting.current.color = next;
    else waiting.current = { color: next, frame: requestAnimationFrame(send) };
  };
  const settle = () => {
    if (short.current) pick(short.current);
  };
  useEffect(
    () => () => {
      settle();
      if (!waiting.current) return;
      cancelAnimationFrame(waiting.current.frame);
      send();
    },
    [],
  );
  return (
    <div className="flex flex-col gap-3">
      <HexColorPicker color={color} onChange={pick} className="color-picker" />
      <div className="flex items-center gap-2">
        <span aria-hidden className="size-9 shrink-0 rounded-xl" style={{ background: color }} />
        <HexColorInput
          prefixed
          color={color}
          // Called for whole codes only, of three digits too.
          onChange={(next) => /^#[0-9a-f]{6}$/i.test(next) && pick(next.toLowerCase())}
          onInput={(event) => {
            const digits = event.currentTarget.value.toLowerCase().replace(/[^0-9a-f]/g, "");
            short.current = digits.length === 3 ? `#${digits.replace(/./g, "$&$&")}` : null;
          }}
          onBlur={settle}
          aria-label={t("Colour code")}
          spellCheck={false}
          className="h-9 w-full min-w-0 rounded-xl bg-hover px-3 text-[0.8125rem] text-paper tabular uppercase outline-none focus:ring-2 focus:ring-signal-line"
        />
        {EyeDropper && (
          <button
            type="button"
            aria-label={t("Pick a colour from the screen")}
            title={t("Pick a colour from the screen")}
            // Escape rejects it.
            onClick={() =>
              void new EyeDropper().open().then(
                ({ sRGBHex }) => pick(sRGBHex.toLowerCase()),
                () => {},
              )
            }
            className="grid size-9 shrink-0 place-items-center rounded-xl text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
          >
            <Pipette className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
