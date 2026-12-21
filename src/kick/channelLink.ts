/** Paths on kick.com that are pages, not channels. */
const RESERVED = new Set([
  "about",
  "browse",
  "categories",
  "category",
  "clips",
  "community-guidelines",
  "dashboard",
  "dmca-policy",
  "drops",
  "following",
  "help",
  "login",
  "privacy-policy",
  "search",
  "settings",
  "signup",
  "subscriptions",
  "support",
  "terms-of-service",
  "video",
  "videos",
]);

const SLUG = /^[A-Za-z0-9_-]{1,40}$/;

/** The channel slug of a `https://kick.com/{channel}` link (and nothing deeper: not clips, videos or the subscribe page), else null. */
export function kickChannelSlug(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || (url.hostname !== "kick.com" && url.hostname !== "www.kick.com")) return null;
  if (url.searchParams.has("clip")) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  const [slug] = segments;
  if (segments.length !== 1 || !slug || !SLUG.test(slug) || RESERVED.has(slug.toLowerCase())) return null;
  return slug.toLowerCase();
}
