/**
 * IVS low-latency extension: the newest segments (still being encoded) are
 * announced as `#EXT-X-PREFETCH:<url>` and served progressively. Kick's web
 * player plays them; hls.js ignores the tag and waits ~2 playlist refreshes,
 * adding ~4 s of delay. Rewriting them as regular segments (the approach
 * Streamlink uses for Twitch, also IVS) lets hls.js fetch them immediately.
 */
const PREFETCH_TAG = "#EXT-X-PREFETCH:";

export function inlinePrefetchSegments(playlist: string, maxPrefetch = Infinity): string {
  if (!playlist.includes(PREFETCH_TAG) || maxPrefetch <= 0) return playlist;
  let lastExtinf: string | null = null;
  let inlined = 0;
  const out: string[] = [];
  for (const line of playlist.split("\n")) {
    if (line.startsWith("#EXTINF:")) {
      lastExtinf = line;
      out.push(line);
    } else if (line.startsWith(PREFETCH_TAG)) {
      // Without a known segment duration we can't describe it; drop the hint.
      if (lastExtinf && inlined < maxPrefetch) {
        out.push(lastExtinf, line.slice(PREFETCH_TAG.length).trim());
        inlined += 1;
      }
    } else {
      out.push(line);
    }
  }
  return out.join("\n");
}

/**
 * Declares the target duration the segments really have. IVS says 6 s for 2 s segments, and hls.js times its playlist refreshes by
 * it: 6 s until the first one and 3 s after one that brought nothing new, longer than a player close to live has buffered.
 */
export function declareRealTargetDuration(playlist: string): string {
  const longest = Math.max(0, ...Array.from(playlist.matchAll(/^#EXTINF:([\d.]+)/gm), (match) => Number(match[1])));
  if (!longest) return playlist;
  return playlist.replace(/^#EXT-X-TARGETDURATION:(\d+)/m, (tag, declared) =>
    longest < Number(declared) ? `#EXT-X-TARGETDURATION:${Math.ceil(longest)}` : tag,
  );
}
