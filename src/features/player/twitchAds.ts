/** Twitch stitches ads into the live playlist and marks them with an `EXT-X-DATERANGE` of this class while they are in it. */
const STITCHED_AD = "twitch-stitched-ad";

export function hasStitchedAd(dateRanges: Record<string, { class?: string } | undefined> | undefined): boolean {
  return Object.values(dateRanges ?? {}).some((range) => range?.class === STITCHED_AD);
}
