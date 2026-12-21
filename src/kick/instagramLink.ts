/** Paths on instagram.com that are pages, not profiles. */
const RESERVED = new Set(["about", "accounts", "direct", "explore", "legal", "p", "reel", "reels", "stories", "tv", "web"]);

const HANDLE = /^[A-Za-z0-9._]{1,30}$/;

/** The handle of an `https://www.instagram.com/{handle}` profile link (and nothing deeper: not posts, reels or stories), else null. */
export function instagramHandle(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || (url.hostname !== "instagram.com" && url.hostname !== "www.instagram.com")) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  const [handle] = segments;
  if (segments.length !== 1 || !handle || !HANDLE.test(handle) || RESERVED.has(handle.toLowerCase())) return null;
  return handle;
}
