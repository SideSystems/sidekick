/**
 * Kick's gift catalog as the website shows it: the picture and colour of each gift (the API sends names and prices only).
 * Gifts missing here are not shown, like on kick.com.
 */
export interface KicksGiftAsset {
  staticUrl: string;
  color: string;
}

const BASE = "https://files.kick.com/kicks/gifts";

export const KICKS_GIFT_ASSETS: Readonly<Record<string, KicksGiftAsset>> = {
  hell_yeah: { staticUrl: `${BASE}/hell-yeah.webp`, color: "#18FBB0" },
  hype: { staticUrl: `${BASE}/hype.webp`, color: "#18FBB0" },
  skull_emoji: { staticUrl: `${BASE}/skull-emoji.webp`, color: "#18FBB0" },
  full_send: { staticUrl: `${BASE}/full-send.webp`, color: "#18FBB0" },
  rage_quit: { staticUrl: `${BASE}/rage-quit-static.webp`, color: "#45ADFC" },
  pack_it_up: { staticUrl: `${BASE}/pack-it-up-static.webp`, color: "#18E9FB" },
  yap: { staticUrl: `${BASE}/yap-static.webp`, color: "#FD72B8" },
  stomp: { staticUrl: `${BASE}/stomp-static.webp`, color: "#18FBB0" },
  flex: { staticUrl: `${BASE}/flex-static.webp`, color: "#FCB645" },
  boooom: { staticUrl: `${BASE}/boom-static.webp`, color: "#75FD45" },
};

export function kicksGiftAsset(giftId: string): KicksGiftAsset | null {
  return Object.hasOwn(KICKS_GIFT_ASSETS, giftId) ? (KICKS_GIFT_ASSETS[giftId] ?? null) : null;
}
