import { SOCIAL_NAMES } from "@/components/SocialIcon";
import type { LinkPlatformId } from "../links";

/** The brands' own colours, each dark enough for white on it. Null for the partner's own web, which takes the theme's. */
export const PLATFORM_COLOR: Record<LinkPlatformId, string | null> = {
  youtube: "#d9140f",
  instagram: "#c13584",
  x: "#2b2f2d",
  tiktok: "#1f2322",
  discord: "#5865f2",
  kick: "#1b7c09",
  soundcloud: "#c94300",
  spotify: "#17813d",
  facebook: "#1769e0",
  twitch: "#7d3be0",
  web: null,
};

/** In English, for `t()`. */
export function platformName(platform: LinkPlatformId): string {
  if (platform === "web") return "Website";
  return platform === "kick" ? "Kick" : SOCIAL_NAMES[platform];
}

export const platformIcon = (platform: LinkPlatformId) => (platform === "web" ? "lucide:Globe" : `brand:${platform}`);
