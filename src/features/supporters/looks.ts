import type { CSSProperties } from "react";
import list from "../../../server/api/_looks.json";
import { PAINTS } from "./art";

/** How far the supporter heart has grown: 0 hollow, 1 filled, 2 small wings, 3 large wings, 4 gold wings. */
export type Tier = 0 | 1 | 2 | 3 | 4;
export type NameStyle = "solid" | "gradient" | "halves";

/** Pairs of colours for the heart, the name and the card together. Each reads on the app's dark panels (4.8:1 at least). */
export const PALETTES = {
  sidekick: { label: "SideKick", a: "#a855ff", b: "#18f07f" },
  sunset: { label: "Sunset", a: "#ff7a59", b: "#ffc83d" },
  ocean: { label: "Ocean", a: "#4a94ff", b: "#3df0ff" },
  raspberry: { label: "Raspberry", a: "#ff5c94", b: "#ffb3d0" },
  ice: { label: "Ice", a: "#8fb8ff", b: "#f0f6ff" },
  lava: { label: "Lava", a: "#ff5a52", b: "#ff9a3d" },
  forest: { label: "Forest", a: "#2fbf71", b: "#c6f03d" },
  candy: { label: "Candy", a: "#ff7ad9", b: "#7ad7ff" },
  midnight: { label: "Midnight", a: "#8b7bff", b: "#cf9bff" },
  copper: { label: "Copper", a: "#d98a5b", b: "#ffd9b0" },
  graphite: { label: "Graphite", a: "#8b93a7", b: "#e6e9f0" },
  phantom: { label: "Phantom", a: "#5ff0c8", b: "#d9c2ff" },
} as const;
export type PaletteId = keyof typeof PALETTES;

const TIER_DAYS = [90, 180, 365, 730];

export function tierFor(totalDays: number): Tier {
  return TIER_DAYS.filter((days) => totalDays >= days).length as Tier;
}

/** Shows the background through the letters. */
const CLIPPED: CSSProperties = { backgroundClip: "text", WebkitBackgroundClip: "text", color: "transparent" };

/** The name's own text stays: only its colour changes, so copying and screen readers work as before. */
export function nameCss(palette: PaletteId, style: NameStyle): CSSProperties {
  const { a, b } = PALETTES[palette];
  if (style === "solid") return { color: b };
  return {
    backgroundImage: style === "halves" ? `linear-gradient(90deg, ${a} 50%, ${b} 50%)` : `linear-gradient(90deg, ${a}, ${b})`,
    ...CLIPPED,
  };
}

export type LookSlot = "palette" | "name" | "ornament" | "frame" | "background";
export type Rarity = "common" | "rare" | "epic" | "legendary";
/** One thing to wear. `id` is the slot and the piece, e.g. `background:echo`; a {@link Look} holds only the piece. */
export interface LookPiece {
  id: string;
  slot: LookSlot;
  label: string;
  /** Null for the basic looks and milestones, which no box holds. */
  rarity: Rarity | null;
  /** `basic`, `box`, `milestone:<days>` for a look that comes with the time supported, or `upload` for the person's own background. */
  gain: string;
  set?: string;
}

/** Every piece there is: the server draws from and checks against the same file. */
export const LOOKS = list as readonly LookPiece[];
const KNOWN = new Set(LOOKS.map((look) => look.id));

/** What a supporter wears. */
export interface Look extends Record<LookSlot, string> {
  palette: PaletteId;
  flag: string | null;
  showDays: boolean;
  showNumber: boolean;
  sheen: boolean;
}

export const DEFAULT_LOOK: Look = {
  palette: "sidekick",
  name: "gradient",
  ornament: "ring",
  frame: "none",
  background: "gradient",
  flag: null,
  showDays: true,
  showNumber: false,
  sheen: true,
};

/** A look from the server: a piece this version does not know gives way to the default one, and the rest stays. */
export function knownLook(raw: unknown): Look {
  const from = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof Look, unknown>>;
  const piece = (slot: LookSlot) => (KNOWN.has(`${slot}:${String(from[slot])}`) ? String(from[slot]) : DEFAULT_LOOK[slot]);
  const flag = (key: "showDays" | "showNumber" | "sheen") => (typeof from[key] === "boolean" ? from[key] : DEFAULT_LOOK[key]);
  return {
    palette: piece("palette") as PaletteId,
    name: piece("name"),
    ornament: piece("ornament"),
    frame: piece("frame"),
    background: piece("background"),
    flag: typeof from.flag === "string" && /^[a-z]{2}$/.test(from.flag) ? from.flag : null,
    showDays: flag("showDays"),
    showNumber: flag("showNumber"),
    sheen: flag("sheen"),
  };
}

const isNameStyle = (name: string): name is NameStyle => name === "solid" || name === "gradient" || name === "halves";

/** The name in the person's look; null for a paint this version cannot draw. The glow blurs small names, so only a card asks for it. */
export function lookNameCss(look: Look, glow = false): CSSProperties | null {
  if (look.flag) {
    // White under the flag, and a light veil over it, keep dark stripes readable.
    return {
      ...CLIPPED,
      backgroundImage: `linear-gradient(#ffffff38, #ffffff38), url(/flags/${look.flag}.svg), linear-gradient(#fff, #fff)`,
      backgroundSize: "auto, 100% 0.95em, auto",
      backgroundPosition: "0 0, 0 62%, 0 0",
      backgroundRepeat: "no-repeat",
    };
  }
  if (look.name === "glow") {
    const { a, b } = PALETTES[look.palette];
    return { color: b, ...(glow && { textShadow: `0 0 7px ${a}99` }) };
  }
  if (isNameStyle(look.name)) return nameCss(look.palette, look.name);
  const paint = PAINTS[look.name];
  return paint ? { ...CLIPPED, ...paint } : null;
}

export interface SevenTvPaintCss {
  backgroundImage: string;
  backgroundSize?: string;
  filter?: string;
}

/** What colours a name: the SideKick look, else the 7TV paint; the other way round for viewers who prefer 7TV. Null: the chat colour. */
export function resolveNamePaint({
  supporter,
  sevenTv,
  preferSevenTv,
  css = lookNameCss,
}: {
  supporter: { past: boolean; look: Look } | null;
  sevenTv: SevenTvPaintCss | null | undefined;
  preferSevenTv: boolean;
  /** A card draws the look with more effects than chat. */
  css?: (look: Look) => CSSProperties | null;
}): CSSProperties | null {
  const own = supporter && !supporter.past ? css(supporter.look) : null;
  const theirs = sevenTv
    ? {
        ...CLIPPED,
        backgroundImage: sevenTv.backgroundImage,
        backgroundSize: sevenTv.backgroundSize,
        backgroundPosition: "center",
        filter: sevenTv.filter,
      }
    : null;
  return preferSevenTv ? (theirs ?? own) : (own ?? theirs);
}

/** The look with one piece put on. */
export function wear(look: Look, piece: LookPiece): Look {
  return { ...look, [piece.slot]: piece.id.slice(piece.slot.length + 1), ...(piece.slot === "name" && { flag: null }) };
}
