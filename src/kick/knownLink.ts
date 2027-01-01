import type { SocialPlatform } from "./socials";
import { instagramHandle } from "./instagramLink";
import { t } from "@/i18n";

/** The sites a chat link can be a chip for: the broadcaster socials, plus Spotify, SoundCloud and Twitch. */
export type LinkPlatform = SocialPlatform | "spotify" | "soundcloud" | "twitch";

/** A link to a well-known site, reduced to what a chip shows: the site's mark and a short label. Nothing is looked up. */
export interface KnownLink {
  platform: LinkPlatform;
  /** "@handle" for a profile, else what the link is: "Video", "Server invite". */
  label: string;
}

const HANDLE = /^[A-Za-z0-9._]{1,30}$/;
const ID = /^[A-Za-z0-9_-]{5,}$/;

/** Paths on x.com that are pages, not profiles. */
const X_RESERVED = new Set([
  "compose",
  "explore",
  "hashtag",
  "home",
  "i",
  "intent",
  "login",
  "messages",
  "notifications",
  "search",
  "settings",
  "share",
]);

function parse(link: string): { host: string; segments: string[]; url: URL } | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return { host: url.hostname.toLowerCase().replace(/^(www|m)\./, ""), segments: url.pathname.split("/").filter(Boolean), url };
}

function youtube(host: string, segments: string[], url: URL): string | null {
  const [first, second] = segments;
  if (host === "youtu.be") return first && ID.test(first) ? "Video" : null;
  if (host !== "youtube.com") return null;
  if (first === "watch") return ID.test(url.searchParams.get("v") ?? "") ? "Video" : null;
  if ((first === "shorts" || first === "live") && second && ID.test(second)) return first === "shorts" ? "Short" : t("Live stream");
  if (first === "playlist") return url.searchParams.has("list") ? "Playlist" : null;
  if (first?.startsWith("@") && HANDLE.test(first.slice(1)) && segments.length === 1) return first;
  if (first === "channel" && second && segments.length === 2) return "Channel";
  return null;
}

function discord(host: string, segments: string[]): string | null {
  const [first, second] = segments;
  if (host === "discord.gg") return first && segments.length === 1 && ID.test(first) ? t("Server invite") : null;
  if (host === "discord.com" && first === "invite" && second && segments.length === 2 && ID.test(second)) return t("Server invite");
  return null;
}

/** Paths on twitch.tv that are pages, not channels. */
const TWITCH_RESERVED = new Set([
  "directory",
  "downloads",
  "jobs",
  "login",
  "p",
  "settings",
  "signup",
  "store",
  "subscriptions",
  "turbo",
  "videos",
  "wallet",
]);

function twitch(host: string, segments: string[]): string | null {
  const [first, second, third] = segments;
  if (host === "clips.twitch.tv") return first && segments.length === 1 && ID.test(first) ? "Clip" : null;
  if (host !== "twitch.tv") return null;
  if (first === "videos") return second && segments.length === 2 && /^\d+$/.test(second) ? "Video" : null;
  if (!first || !/^\w{3,25}$/.test(first) || TWITCH_RESERVED.has(first.toLowerCase())) return null;
  if (segments.length === 1) return first;
  if (second === "clip" && third && segments.length === 3 && ID.test(third)) return "Clip";
  return null;
}

const SPOTIFY_KINDS: Record<string, string> = {
  track: "Track",
  album: "Album",
  artist: "Artist",
  playlist: "Playlist",
  episode: "Episode",
  show: "Podcast",
  user: "Profile",
};

function spotify(host: string, segments: string[]): string | null {
  if (host !== "open.spotify.com") return null;
  // A locale prefix ("intl-cz") may come first.
  const rest = segments[0]?.startsWith("intl-") ? segments.slice(1) : segments;
  const [kind, id] = rest;
  const label = kind ? SPOTIFY_KINDS[kind] : undefined;
  return label && id && rest.length === 2 && /^[A-Za-z0-9]{10,}$/.test(id) ? label : null;
}

/** Paths on soundcloud.com that are pages, not profiles. */
const SOUNDCLOUD_RESERVED = new Set([
  "charts",
  "discover",
  "feed",
  "jobs",
  "library",
  "messages",
  "notifications",
  "pages",
  "search",
  "settings",
  "signin",
  "stream",
  "tags",
  "upload",
  "you",
]);
/** Parts of a profile, where a track's name would be. */
const SOUNDCLOUD_TABS = new Set([
  "albums",
  "comments",
  "followers",
  "following",
  "likes",
  "popular-tracks",
  "reposts",
  "sets",
  "spotlight",
  "tracks",
]);

function soundcloud(host: string, segments: string[]): string | null {
  // A share link: what it leads to only SoundCloud knows.
  if (host === "on.soundcloud.com") return segments.length === 1 ? "SoundCloud" : null;
  if (host !== "soundcloud.com") return null;
  // A private track or playlist has its secret after its name (which may start with `s-` too).
  const secretAt = segments[1] === "sets" ? 3 : 2;
  const secret = segments.length === secretAt + 1 && segments[secretAt]?.startsWith("s-");
  const [user, ...rest] = secret ? segments.slice(0, secretAt) : segments;
  if (!user || !/^[\w-]+$/.test(user) || SOUNDCLOUD_RESERVED.has(user)) return null;
  if (rest.length === 0) return `@${user}`;
  if (rest.length === 2 && rest[0] === "sets") return "Playlist";
  return rest.length === 1 && !SOUNDCLOUD_TABS.has(rest[0]!) ? "Track" : null;
}

function x(host: string, segments: string[]): string | null {
  if (host !== "x.com" && host !== "twitter.com") return null;
  const [handle, kind, id] = segments;
  if (!handle || !HANDLE.test(handle) || X_RESERVED.has(handle.toLowerCase())) return null;
  if (segments.length === 1) return `@${handle}`;
  if (kind === "status" && id && /^\d+$/.test(id) && segments.length === 3) return t("Post by @{handle}", { handle: handle });
  return null;
}

function tiktok(host: string, segments: string[]): string | null {
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com") return segments.length === 1 ? "Video" : null;
  if (host !== "tiktok.com") return null;
  const [first, kind, id] = segments;
  if (!first?.startsWith("@") || !HANDLE.test(first.slice(1))) return null;
  if (segments.length === 1) return first;
  if (kind === "video" && id && /^\d+$/.test(id) && segments.length === 3) return t("Video by {first}", { first: first });
  return null;
}

function instagram(link: string, host: string, segments: string[]): string | null {
  const handle = instagramHandle(link);
  if (handle) return `@${handle}`;
  const [kind, id] = segments;
  if (host !== "instagram.com" || segments.length !== 2 || !id || !ID.test(id)) return null;
  if (kind === "p") return "Post";
  if (kind === "reel") return "Reel";
  return null;
}

/** What a link to YouTube, Discord, Twitch, Spotify, SoundCloud, X, TikTok or Instagram is (a profile, a video, an invite), or null for any other link. */
export function knownLink(link: string): KnownLink | null {
  const parsed = parse(link);
  if (!parsed) return null;
  const { host, segments, url } = parsed;
  const found: [LinkPlatform, string | null][] = [
    ["youtube", youtube(host, segments, url)],
    ["discord", discord(host, segments)],
    ["twitch", twitch(host, segments)],
    ["spotify", spotify(host, segments)],
    ["soundcloud", soundcloud(host, segments)],
    ["x", x(host, segments)],
    ["tiktok", tiktok(host, segments)],
    ["instagram", instagram(link, host, segments)],
  ];
  for (const [platform, label] of found) if (label) return { platform, label };
  return null;
}

/** Whether the site can tell the title of this link (a video, a track, an invite), as opposed to a profile or a page it only names. */
export function hasPreview({ platform, label }: KnownLink): boolean {
  switch (platform) {
    case "soundcloud":
      return !label.startsWith("@");
    case "youtube":
      return !label.startsWith("@") && label !== "Channel";
    case "tiktok":
      return label.startsWith("Video");
    case "spotify":
    case "discord":
      return true;
    default:
      return false;
  }
}
