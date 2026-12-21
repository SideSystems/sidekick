/** Kick's collectible rarities, each with its colour. */
const RARITY_COLOR: Record<string, string> = {
  common: "#a6adb4",
  uncommon: "#53fc18",
  rare: "#3fa9ff",
  epic: "#b26cff",
  legendary: "#f5b13d",
  mythic: "#ff4fa3",
};

export function rarityColor(rarity: string): string {
  return RARITY_COLOR[rarity.toLowerCase()] ?? "#a6adb4";
}
