/**
 * Turns what a partner chose into the app's own colour variables, to be set again on a part of the page. Nothing inside that part has to
 * know about it, so every block and every look works with every colour.
 */
import type { CSSProperties } from "react";
import { pictureVar } from "./pictures";
import type { Block, Style } from "./schema";

const WHITE = "#ffffff";
const BLACK = "#0a0a0b";
/** The ground and the sheets of the app; all its themes are about this dark. */
const GROUND = [BLACK];
const SHEET = ["#111113"];
/** The app's accent. The viewer's theme may have another, about as bright. */
const GREEN = "#18f07f";
/** The least contrast of text, and of an accent, which is only ever large or beside text (WCAG 2.2, AA). */
const READABLE = 4.5;
const VISIBLE = 3;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

const worst = (color: string, under: readonly string[]) => Math.min(...under.map((stop) => contrast(color, stop)));

/** Dark or light, whichever reads better everywhere on `under`. */
export const inkOn = (under: readonly string[]) => (worst(WHITE, under) >= worst(BLACK, under) ? WHITE : BLACK);

/** `percent` of `top` over `bottom`. */
function blend(top: string, bottom: string, percent: number): string {
  const below = channels(bottom);
  const mixed = channels(top).map((v, i) => Math.round((v * percent + below[i]! * (100 - percent)) / 100));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** A colour with `percent` of black over it. */
export const darkened = (color: string, percent: number) => blend(BLACK, color, percent);

/** A picture as a `background`: darkened, over its own colour, which is also all there is until it loads. `focus` is in percent from the top. */
export function pictureBackground(picture: string | undefined, color: string, dark: number, focus = 50): string {
  const shade = mix(BLACK, dark);
  return `linear-gradient(${shade}, ${shade}), ${picture ? pictureVar(picture) : "none"} 50% ${focus}% / cover no-repeat ${color}`;
}

const over = (stops: readonly string[], behind: readonly string[], percent: number) =>
  stops.flatMap((stop) => behind.map((below) => blend(stop, below, percent)));

const mix = (color: string, percent: number, rest = "transparent") => `color-mix(in srgb, ${color} ${percent}%, ${rest})`;

export interface Paint {
  /** Undefined leaves the one the part has. */
  background: string | undefined;
  vars: Record<`--${string}`, string>;
  radius: number | undefined;
  /** The colours text on it may sit on. */
  under: readonly string[];
  /** Dark text is on a light ground, unlike anywhere else in the app. */
  light: boolean;
  /** What cannot be read well. */
  problem: "text" | "accent" | null;
}

/**
 * `behind` is what shows through: the `under` of the part below this one. `sheet` is what the default background looks like there, and
 * `inherited` the accent there when it is not the theme's.
 */
export function paint(
  style: Style | undefined,
  behind: readonly string[] = GROUND,
  sheet: readonly string[] = SHEET,
  inherited: string = GREEN,
): Paint {
  const { bgType, bg, bg2, picture, dark = 0, button, accent, text, radius } = style ?? {};
  // shortcut: the text is chosen by the picture's average colour, so a picture with both bright and dark places needs darkening.
  const isPicture = bgType === "picture" && bg !== undefined;
  const opacity = isPicture ? 100 : (style?.opacity ?? 100);
  const stops = isPicture ? [darkened(bg, dark)] : bgType === "color" && bg ? [bg] : bgType === "gradient" && bg && bg2 ? [bg, bg2] : null;
  const faded = (color: string) => (opacity < 100 ? mix(color, opacity) : color);
  const background = isPicture
    ? pictureBackground(picture, bg, dark)
    : stops
      ? stops.length > 1
        ? `linear-gradient(135deg, ${stops.map(faded).join(", ")})`
        : faded(stops[0]!)
      : bgType === "none"
        ? "transparent"
        : opacity < 100
          ? faded("var(--color-graphite)")
          : undefined;
  const under = bgType === "none" ? behind : over(stops ?? sheet, behind, opacity);

  const vars: Paint["vars"] = {};
  const ink = text ?? (bgType || opacity < 100 ? inkOn(under) : undefined);
  if (ink) {
    // Weaker text needs a strong one to start from.
    const strong = worst(ink, under) >= 8;
    const ground = stops && opacity === 100 ? stops[0]! : under[0]!;
    vars["--color-ink"] = ground;
    vars["--color-paper"] = ink;
    vars["--color-mist"] = mix(ink, strong ? 82 : 94);
    vars["--color-fog"] = mix(ink, strong ? 68 : 86);
    vars["--color-seam"] = mix(ink, 12);
    vars["--color-seam-strong"] = mix(ink, 22);
    vars["--color-raised"] = mix(ink, 10, ground);
    vars["--color-hover"] = mix(ink, 17, ground);
  }
  const seen = (color: string) => worst(color, under) >= 2.5;
  const signal = accent ?? (ink && !seen(inherited) ? (seen(GREEN) ? GREEN : inkOn(under)) : undefined);
  if (signal) {
    const on = inkOn([signal]);
    vars["--color-signal"] = signal;
    vars["--color-signal-hover"] = mix(signal, 88, on);
    vars["--color-signal-dim"] = mix(signal, 80, on);
    vars["--color-signal-ink"] = on;
    vars["--color-signal-soft"] = mix(signal, 14);
    vars["--color-signal-line"] = mix(signal, 40);
  }
  if (button) {
    const on = inkOn([button]);
    vars["--color-raised"] = button;
    vars["--color-hover"] = mix(button, 88, on);
    vars["--on-button"] = on;
  }
  return {
    background,
    vars,
    radius,
    under,
    light: ink !== undefined && luminance(ink) < 0.18,
    problem: ink && worst(ink, under) < READABLE ? "text" : accent && worst(accent, under) < VISIBLE ? "accent" : null,
  };
}

/** The same for a part that also holds whole sheets, menus and a ground of its own: the page and the chat. */
export function paintPlace(style: Style | undefined, behind?: readonly string[]): Paint {
  const painted = paint(style, behind);
  const ink = painted.vars["--color-paper"];
  if (!ink) return painted;
  const ground = painted.under[0]!;
  return {
    ...painted,
    vars: {
      ...painted.vars,
      "--color-graphite": mix(ink, 6, ground),
      "--color-panel": painted.background === undefined ? "var(--color-graphite)" : "transparent",
    },
  };
}

/** Goes on the element that holds the part: the colours, and its own text colour, which would otherwise be inherited already worked out. */
export function paintProps({ vars, light }: Paint) {
  return {
    "data-light": light || undefined,
    // Text on a button of the partner's colour reads on that colour (index.css).
    "data-button": "--on-button" in vars || undefined,
    style: { ...vars, ...(vars["--color-paper"] && { color: "var(--color-paper)" }) } as CSSProperties,
  };
}

/** Looks that are a coloured card by themselves. */
export const isCard = ({ type, look }: Block) =>
  (type === "discord" && look !== "row") || (type === "link" && look === "button") || (type === "code" && look === "voucher");

/** A block takes the look of all of them, except for what it has of its own. */
export function paintBlock(
  block: Block,
  theme: Style | undefined,
  behind?: readonly string[],
  sheet?: readonly string[],
  inherited?: string,
): Paint {
  const own = block.style;
  // The theme's text and see-through belong to the theme's background, so they go with it.
  const { bgType, bg, bg2, picture, dark, opacity, text, ...rest } = theme ?? {};
  const keepsColor = own?.bgType !== undefined || isCard(block);
  return paint({ ...(keepsColor ? rest : theme), ...own }, behind, sheet, inherited);
}
