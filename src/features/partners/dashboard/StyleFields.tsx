/** The colours and the background of one part: all the blocks, a single one, what is behind them, the page or the chat. */
import { X } from "lucide-react";
import { Select } from "@/components/Select";
import { t } from "@/i18n";
import type { Paint } from "../layout/paint";
import type { Style } from "../layout/schema";
import { SQUARE } from "./fields";

type Kind = NonNullable<Style["bgType"]>;
type Extra = "opacity" | "button" | "accent" | "text" | "radius";

const KINDS: Record<Kind, string> = { color: "Colour", gradient: "Gradient", none: "No background" };
const START = { bg: "#141c33", bg2: "#5b2a86" };
const MAX_RADIUS = 28;
/** The corners blocks have by themselves. */
const USUAL_RADIUS = 16;

export function StyleFields({
  style = {},
  onChange,
  kinds,
  extras,
  fallback,
  inherited = {},
  problem,
}: {
  style: Style | undefined;
  onChange(change: Partial<Style>): void;
  kinds: readonly Kind[];
  extras: readonly Extra[];
  /** What the default is called: the viewer's theme, or the look of all the blocks. */
  fallback: string;
  /** What counts where this part sets nothing. */
  inherited?: Style;
  problem: Paint["problem"];
}) {
  const { bgType } = style;
  const pickKind = (kind: Kind | "default") => {
    if (kind === "default" || kind === "none")
      return onChange({ bgType: kind === "none" ? kind : undefined, bg: undefined, bg2: undefined });
    onChange({ bgType: kind, bg: style.bg ?? START.bg, bg2: kind === "gradient" ? (style.bg2 ?? START.bg2) : undefined });
  };
  const usual = { opacity: inherited.opacity ?? 100, radius: inherited.radius ?? USUAL_RADIUS };
  const has = (extra: Extra) => extras.includes(extra);
  return (
    <div className="flex flex-col gap-3 text-[0.8125rem] text-mist">
      <div className="flex flex-col gap-1.5">
        {t("Background")}
        <Select<Kind | "default">
          value={bgType ?? "default"}
          label={t("Background")}
          onChange={pickKind}
          options={[{ value: "default", label: fallback }, ...kinds.map((kind) => ({ value: kind, label: t(KINDS[kind]) }))]}
          className="w-full"
        />
      </div>
      {(bgType === "color" || bgType === "gradient") && (
        <Color
          label={bgType === "gradient" ? t("From") : t("Background colour")}
          value={style.bg}
          usual={START.bg}
          onChange={(bg) => onChange({ bg })}
        />
      )}
      {bgType === "gradient" && <Color label={t("To")} value={style.bg2} usual={START.bg2} onChange={(bg2) => onChange({ bg2 })} />}
      {has("opacity") && bgType !== "none" && (
        <Slider
          label={t("Opacity")}
          value={style.opacity ?? usual.opacity}
          max={100}
          unit=" %"
          onChange={(opacity) => onChange({ opacity: opacity === usual.opacity ? undefined : opacity })}
        />
      )}
      {has("text") && <Color label={t("Text")} value={style.text} usual="#f5f5f7" clear onChange={(text) => onChange({ text })} />}
      {has("accent") && (
        <Color label={t("Accent")} value={style.accent} usual="#18f07f" clear onChange={(accent) => onChange({ accent })} />
      )}
      {has("button") && (
        <Color label={t("Buttons")} value={style.button} usual="#232326" clear onChange={(button) => onChange({ button })} />
      )}
      {has("radius") && (
        <Slider
          label={t("Corners")}
          value={style.radius ?? usual.radius}
          max={MAX_RADIUS}
          unit=" px"
          onChange={(radius) => onChange({ radius: radius === usual.radius ? undefined : radius })}
        />
      )}
      {problem && (
        <p role="status" className="text-xs leading-snug text-amber">
          {problem === "text" ? t("The text is hard to read on this background.") : t("The accent is hard to see on this background.")}
        </p>
      )}
    </div>
  );
}

/** `clear`: it may be left to SideKick, which then picks what can be read. `usual` is where choosing starts. */
export function Color({
  label,
  value,
  usual,
  clear = false,
  onChange,
}: {
  label: string;
  value: string | undefined;
  usual: string;
  clear?: boolean;
  onChange(color: string | undefined): void;
}) {
  return (
    <div className="flex h-9 items-center gap-2">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-2xs text-fog tabular uppercase">{value ?? t("auto")}</span>
        <input
          type="color"
          value={value ?? usual}
          onChange={(e) => onChange(e.target.value)}
          className="size-8 cursor-pointer appearance-none overflow-hidden rounded-full border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-signal [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
          style={{ opacity: value ? 1 : 0.35 }}
        />
      </label>
      {clear && (
        <button
          type="button"
          aria-label={t("{name}: back to automatic", { name: label })}
          title={t("Back to automatic")}
          disabled={!value}
          onClick={() => onChange(undefined)}
          className={SQUARE}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

function Slider({
  label,
  value,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  unit: string;
  onChange(value: number): void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex justify-between">
        {label}
        <span className="text-2xs text-fog tabular">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={0}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer accent-signal"
      />
    </label>
  );
}
