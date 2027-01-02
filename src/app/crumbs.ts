import { t } from "@/i18n";

/** Where the page sits, as words: the section, then the channel or category in it. */
export function crumbsFor(location: string): string[] {
  const [, first, second, third, fourth] = location.split("/").map(decodeURIComponent);
  const words = (slug: string) => slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  switch (first) {
    case "":
    case undefined:
      return [t("Home")];
    case "browse":
      return [t("Browse")];
    case "following":
      return [t("Following")];
    case "multi":
      return [t("Multistream")];
    case "reels":
      return [t("Reels")];
    case "events":
      return second ? [t("Events"), words(second)] : [t("Events")];
    case "partners":
      return second ? [t("SideKick Partners"), t("All")] : [t("SideKick Partners")];
    case "dashboard":
      return [t("Streamer Dashboard")];
    case "support":
      return [t("Support")];
    case "drops":
      return [t("Drops")];
    case "subscriptions":
      return [t("Subscriptions")];
    case "collectibles":
      return [t("Collectibles")];
    case "wrapped":
      return [t("SideKick Wrapped")];
    case "category":
      return [t("Browse"), words((second ?? "").replace(/^twitch:/, ""))];
    case "c":
      if (third === "mod") return [second ?? "", t("Mod dashboard")];
      if (third === "videos" && fourth) return [second ?? "", t("Video")];
      return [second ?? ""];
    case "t":
      return [second ?? ""];
    default:
      return [t("Home")];
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The page's address on its platform, for the pages that have one there: a channel and its videos. kick.com opens a video by its
 * `recordingId` only, not by the number in the app's path: without it a Kick video has no address.
 */
export function pageUrlFor(location: string, recordingId?: string | null): string | null {
  const [, first, slug, third, fourth] = location.split("/");
  if (first === "t" && slug)
    return third === "videos" && fourth ? `https://www.twitch.tv/videos/${fourth}` : `https://www.twitch.tv/${slug}`;
  if (first !== "c" || !slug) return null;
  if (third !== "videos" || !fourth) return `https://kick.com/${slug}`;
  return recordingId && UUID.test(recordingId) ? `https://kick.com/${slug}/videos/${recordingId}` : null;
}
