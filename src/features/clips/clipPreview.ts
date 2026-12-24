import type { MediaEvent, MediaPlayer } from "@/features/player/mediaPlayer";
import { segmentBoundaries } from "@/kick/unofficial/clipCreate";

/** The segments' lengths in seconds, in order; none for a master playlist. */
export function segmentDurations(playlist: string): number[] {
  return [...playlist.matchAll(/^#EXTINF:([\d.]+)/gm)].map((match) => Number(match[1]));
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`playlist: ${response.status}`);
  return response.text();
}

/** The edges of the segments of the preview at `url`, whose variants are all cut alike. Rejects when it has none. */
export async function loadClipEdges(url: string, get: (url: string) => Promise<string> = fetchText): Promise<number[]> {
  let playlist = await get(url);
  const variant = /^#EXT-X-STREAM-INF:.*\r?\n([^#\s].*)$/m.exec(playlist)?.[1];
  if (variant) playlist = await get(new URL(variant.trim(), url).href);
  const edges = segmentBoundaries(segmentDurations(playlist));
  if (edges.length < 2) throw new Error("playlist: no segments");
  return edges;
}

/** Longer without a report the player does not play. */
const AHEAD_MAX_S = 0.5;
const REPORTS: readonly MediaEvent[] = ["timeupdate", "seeking", "seeked", "play", "playing", "pause"];

/** The player's time for a playhead drawn every frame: mpv reports it four times a second, this runs it on in between. */
export function smoothTime(
  media: Pick<MediaPlayer, "currentTime" | "paused" | "playbackRate" | "addEventListener" | "removeEventListener">,
  now: () => number = () => performance.now(),
): { read(): number; stop(): void } {
  let reported = media.currentTime;
  let at = now();
  const read = () => {
    const { currentTime, paused, playbackRate } = media;
    if (currentTime !== reported || paused) {
      reported = currentTime;
      at = now();
    }
    return currentTime + Math.min(AHEAD_MAX_S, ((now() - at) / 1000) * playbackRate);
  };
  for (const event of REPORTS) media.addEventListener(event, read);
  return {
    read,
    stop: () => {
      for (const event of REPORTS) media.removeEventListener(event, read);
    },
  };
}
