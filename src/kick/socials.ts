/** A broadcaster's social profile, as a link the app may open. */
export type SocialPlatform = "instagram" | "x" | "youtube" | "tiktok" | "discord" | "facebook";

export interface SocialLink {
  platform: SocialPlatform;
  /** What to show: the handle as the broadcaster entered it, without "@". */
  label: string;
  url: string;
}

interface PlatformRule {
  /** Hosts a full URL may point to (subdomains included). */
  hosts: readonly string[];
  /** Profile URL for a bare handle. */
  profile: (handle: string) => string;
}

const PLATFORMS: Record<SocialPlatform, PlatformRule> = {
  instagram: { hosts: ["instagram.com"], profile: (h) => `https://www.instagram.com/${h}` },
  x: { hosts: ["x.com", "twitter.com"], profile: (h) => `https://x.com/${h}` },
  youtube: { hosts: ["youtube.com", "youtu.be"], profile: (h) => `https://www.youtube.com/@${h}` },
  tiktok: { hosts: ["tiktok.com"], profile: (h) => `https://www.tiktok.com/@${h}` },
  discord: { hosts: ["discord.gg", "discord.com"], profile: (h) => `https://discord.gg/${h}` },
  facebook: { hosts: ["facebook.com", "fb.com"], profile: (h) => `https://www.facebook.com/${h}` },
};

/** Display order, matching kick.com. */
export const SOCIAL_PLATFORMS = Object.keys(PLATFORMS) as SocialPlatform[];

/** The hosts of a platform's own pages. */
export function socialHosts(platform: SocialPlatform): readonly string[] {
  return PLATFORMS[platform].hosts;
}

const HANDLE = /^[\w.-]{1,100}$/;

/** Whether a host is one of these sites or their subdomain. */
export function hostAllowed(host: string, hosts: readonly string[]): boolean {
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Turns what a broadcaster typed into a safe link: a handle ("pixelfox_tv",
 * "@pixelfox_tv") or a full https URL on the platform's own domain. Anything
 * else (other hosts, odd characters, other schemes) is dropped.
 */
export function socialLink(platform: SocialPlatform, value: string | null | undefined): SocialLink | null {
  const raw = value?.trim();
  if (!raw) return null;
  const rule = PLATFORMS[platform];

  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || !hostAllowed(url.hostname.toLowerCase(), rule.hosts)) return null;
      const path = url.pathname.replace(/\/+$/, "");
      return { platform, label: path.split("/").pop()?.replace(/^@/, "") || url.hostname, url: url.href };
    } catch {
      return null;
    }
  }

  const handle = raw.replace(/^@/, "");
  return HANDLE.test(handle) ? { platform, label: handle, url: rule.profile(handle) } : null;
}
