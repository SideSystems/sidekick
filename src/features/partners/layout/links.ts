/** The checks of addresses and days in a partner's blocks. The server makes the same ones (server/api/_layout.js). */
import { z } from "zod";
import { hostAllowed, socialHosts } from "@/kick/socials";
import type { Block } from "./schema";

export const LINK_PLATFORMS = [
  "youtube",
  "instagram",
  "tiktok",
  "x",
  "discord",
  "kick",
  "twitch",
  "spotify",
  "soundcloud",
  "facebook",
  "web",
] as const;
export type LinkPlatformId = (typeof LINK_PLATFORMS)[number];

/** Null for a web of the partner's own, which may be anywhere. */
function hostsOf(platform: LinkPlatformId): readonly string[] | null {
  switch (platform) {
    case "web":
      return null;
    case "twitch":
      return ["twitch.tv"];
    case "kick":
      return ["kick.com"];
    case "spotify":
      return ["open.spotify.com"];
    case "soundcloud":
      return ["soundcloud.com"];
    default:
      return socialHosts(platform);
  }
}

function parse(url: string): URL | null {
  if (url.length > 500) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed : null;
  } catch {
    return null;
  }
}

const shown = (url: URL) => url.hostname.replace(/^www\./, "");

/** The site an address leads to, to show beside the link; null for an address nobody should open. */
export function safeHost(url: string): string | null {
  const parsed = parse(url);
  return parsed && shown(parsed);
}

export function isDiscordInvite(url: string): boolean {
  const parsed = parse(url);
  return !!parsed && /^(discord\.gg|discord\.com\/invite)\/[\w-]+\/?$/.test(parsed.host.replace(/^www\./, "") + parsed.pathname);
}

/** Like `safeHost`, and the address must be on the platform's own site. */
export function platformHost(platform: LinkPlatformId, url: string): string | null {
  const parsed = parse(url);
  const hosts = hostsOf(platform);
  return parsed && (!hosts || hostAllowed(parsed.hostname, hosts)) ? shown(parsed) : null;
}

/** The name in `blerp.com/x/<name>`, from the address or by itself; null for none, undefined for what cannot be one. */
export function blerpNameOf(raw: string): string | null | undefined {
  const name = raw.trim().replace(/^(https:\/\/)?(www\.)?blerp\.com\/x\/([^/]*)\/?$/i, "$3");
  return name === "" ? null : /^[A-Za-z0-9_-]{1,50}$/.test(name) ? name : undefined;
}

/** The id of a Kick clip in its link, or by itself. */
export const clipIdOf = (link: string) => /(?:^|[/=])(clip_[A-Za-z0-9]{10,40})(?![A-Za-z0-9])/.exec(link.trim())?.[1];

/** The name in kick.com/<name>. Kick refuses a whole question with a name over 25 characters in it. */
export const isChannelName = (name: string) => /^[A-Za-z0-9_-]{1,25}$/.test(name);

/** `YYYY-MM-DD`, a day that exists. */
export const isDay = (day: string) => z.iso.date().safeParse(day).success;

const BAD_DAY = "This date does not exist";
const BAD_URL = "The address has to start with https://";

/** What stops the block from being published, in English for `t()`, or null. */
export function blockProblem(block: Block): string | null {
  switch (block.type) {
    case "link":
      if (!block.label.trim()) return "Add a label";
      return safeHost(block.url) ? null : BAD_URL;
    case "discord":
      if (!block.label.trim()) return "Add a label";
      return isDiscordInvite(block.url) ? null : "Add an invite such as https://discord.gg/name";
    case "links":
      return block.rows.every((row) => platformHost(row.platform, row.url)) ? null : "A link does not lead to the site chosen for it";
    case "schedule":
      if (block.pause && !isDay(block.pause)) return BAD_DAY;
      return block.rows.every((row) => row.start) ? null : "A stream has no start";
    case "countdown":
      return Number.isNaN(Date.parse(block.at)) ? "Choose a date and time" : null;
    case "code":
      if (!block.code.trim()) return "Add the code";
      if (block.until && !isDay(block.until.day)) return BAD_DAY;
      return !block.url || safeHost(block.url) ? null : BAD_URL;
    case "card":
      return !block.url || safeHost(block.url) ? null : BAD_URL;
    case "friends":
      return block.rows.every((row) => isChannelName(row.slug)) ? null : "A channel has only the name from its address on Kick";
    default:
      return null;
  }
}
