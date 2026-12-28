import type { CSSProperties } from "react";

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

/** The name's own text stays: only its colour changes, so copying and screen readers work as before. */
export function nameCss(palette: PaletteId, style: NameStyle): CSSProperties {
  const { a, b } = PALETTES[palette];
  if (style === "solid") return { color: b };
  return {
    backgroundImage: style === "halves" ? `linear-gradient(90deg, ${a} 50%, ${b} 50%)` : `linear-gradient(90deg, ${a}, ${b})`,
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
  };
}
