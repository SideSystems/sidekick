import Hls, {
  type HlsConfig,
  type Loader,
  type LoaderCallbacks,
  type LoaderConfiguration,
  type LoaderContext,
  type LoaderStats,
  type PlaylistLoaderContext,
} from "hls.js";

/** A segment on the playlist timeline, as hls.js lays it out (first segment at 0). */
export interface TimedSegment {
  start: number;
  duration: number;
  /** Wall clock of the segment's first frame (ms), from EXT-X-PROGRAM-DATE-TIME. */
  programDateTime: number | null;
}

/**
 * Kick's recording of the ongoing broadcast is an EVENT playlist that is
 * re-published with `#EXT-X-ENDLIST` every time. Without it, hls.js treats the
 * playlist as live and keeps refreshing it, so playback runs on past the
 * snapshot instead of ending there.
 */
export function stripEndList(playlist: string): string {
  return playlist.replace(/^#EXT-X-ENDLIST[^\n]*\n?/m, "");
}

/** Segments of a media playlist with their start times and program date-times. */
export function parseSegments(playlist: string): TimedSegment[] {
  const segments: TimedSegment[] = [];
  let start = 0;
  let pdt: number | null = null;
  let duration: number | null = null;
  for (const raw of playlist.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) {
      const ms = Date.parse(line.slice("#EXT-X-PROGRAM-DATE-TIME:".length));
      pdt = Number.isNaN(ms) ? null : ms;
    } else if (line.startsWith("#EXTINF:")) {
      duration = Number.parseFloat(line.slice("#EXTINF:".length));
    } else if (line && !line.startsWith("#") && duration !== null && Number.isFinite(duration)) {
      segments.push({ start, duration, programDateTime: pdt });
      start += duration;
      // A segment without its own date-time continues from the previous one.
      pdt = pdt === null ? null : pdt + duration * 1000;
      duration = null;
    }
  }
  return segments;
}

/**
 * Playlist position (seconds) showing the frame captured at `wallMs`, or null
 * if the playlist has no dates. Clamped to the playlist's range.
 */
export function positionForWall(segments: readonly TimedSegment[], wallMs: number): number | null {
  let match: TimedSegment | null = null;
  for (const segment of segments) {
    if (segment.programDateTime === null) continue;
    if (segment.programDateTime > wallMs) {
      match ??= segment; // before the first dated segment: its start
      break;
    }
    match = segment;
  }
  if (!match || match.programDateTime === null) return null;
  const offset = Math.min(match.duration, Math.max(0, (wallMs - match.programDateTime) / 1000));
  return match.start + offset;
}

/** URL of the first variant in a master playlist (all variants share one timeline). */
export function firstVariantUrl(master: string, masterUrl: string): string | null {
  const line = master
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  return line ? new URL(line, masterUrl).href : null;
}

/** URL of the variant with the highest bitrate in a master playlist; null when it lists none. */
export function bestVariantUrl(master: string, masterUrl: string): string | null {
  const lines = master.split("\n").map((l) => l.trim());
  let best: { bandwidth: number; uri: string } | null = null;
  lines.forEach((line, i) => {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) return;
    const uri = lines.slice(i + 1).find((l) => l && !l.startsWith("#"));
    const bandwidth = Number(/[:,]BANDWIDTH=(\d+)/.exec(line)?.[1] ?? 0);
    if (uri && (!best || bandwidth > best.bandwidth)) best = { bandwidth, uri };
  });
  const found = best as { uri: string } | null;
  return found && new URL(found.uri, masterUrl).href;
}

/** Level playlists of the live recording without their end marker (see `stripEndList`). */
export class DvrPlaylistLoader implements Loader<PlaylistLoaderContext> {
  context: PlaylistLoaderContext | null = null;
  stats: LoaderStats;
  private readonly inner: Loader<LoaderContext>;

  constructor(config: HlsConfig) {
    const DefaultLoader = Hls.DefaultConfig.loader;
    this.inner = new DefaultLoader(config);
    this.stats = this.inner.stats;
  }

  load(context: PlaylistLoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<PlaylistLoaderContext>): void {
    this.context = context;
    const wrapped: LoaderCallbacks<PlaylistLoaderContext> =
      context.type === "manifest"
        ? callbacks
        : {
            ...callbacks,
            onSuccess: (response, stats, ctx, details) => {
              const data = typeof response.data === "string" ? stripEndList(response.data) : response.data;
              callbacks.onSuccess({ ...response, data }, stats, ctx, details);
            },
          };
    // hls.js itself uses the default loader for playlists; its typings only name the base context.
    this.inner.load(context, config, wrapped as unknown as LoaderCallbacks<LoaderContext>);
    this.stats = this.inner.stats;
  }

  abort(): void {
    this.inner.abort();
  }

  destroy(): void {
    this.inner.destroy();
    this.context = null;
  }
}
