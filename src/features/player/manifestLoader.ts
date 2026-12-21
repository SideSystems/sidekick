import Hls, {
  type HlsConfig,
  type Loader,
  type LoaderCallbacks,
  type LoaderConfiguration,
  type LoaderContext,
  type LoaderStats,
  type PlaylistLoaderContext,
} from "hls.js";
import { fetchMasterPlaylist } from "@/kick/unofficial/webChannel";
import { declareRealTargetDuration, inlinePrefetchSegments } from "./prefetch";

function freshStats(): LoaderStats {
  return {
    aborted: false,
    loaded: 0,
    retry: 0,
    total: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: 0, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 },
  };
}

/** Twitch answers the webview's Origin with 403 on every playlist (segments are fine), so its level playlists go native too. */
export function isTwitchPlaylist(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith(".ttvnw.net");
  } catch {
    return false;
  }
}

/**
 * Playlist loader: the master playlist goes through the native layer (it has
 * no CORS headers); level playlists use hls.js's default XHR loader. In
 * low-latency mode, level playlists get IVS prefetch segments inlined.
 */
export class MasterViaIpcLoader implements Loader<PlaylistLoaderContext> {
  context: PlaylistLoaderContext | null = null;
  stats: LoaderStats = freshStats();
  private readonly fallback: Loader<LoaderContext>;
  private readonly inlinePrefetch: boolean;
  /** Non-progressive playback (Linux) cannot play a prefetch segment until it finishes encoding; cap at 1 so `edge` doesn't jump 2 full segments ahead of playable media. */
  private readonly maxPrefetch: number;
  /** Linux relies on the declared duration to stay far enough from the edge. */
  private readonly realTarget: boolean;
  private request = 0;

  constructor(config: HlsConfig) {
    const DefaultLoader = Hls.DefaultConfig.loader;
    this.fallback = new DefaultLoader(config);
    this.inlinePrefetch = config.lowLatencyMode;
    this.maxPrefetch = config.progressive ? Infinity : 1;
    this.realTarget = config.progressive;
  }

  load(context: PlaylistLoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<PlaylistLoaderContext>): void {
    if (context.type !== "manifest" && !isTwitchPlaylist(context.url)) {
      const wrapped: LoaderCallbacks<PlaylistLoaderContext> = this.inlinePrefetch
        ? {
            ...callbacks,
            onSuccess: (response, stats, ctx, details) => {
              let data = response.data;
              if (typeof data === "string") {
                const inlined = inlinePrefetchSegments(data, this.maxPrefetch);
                data = this.realTarget ? declareRealTargetDuration(inlined) : inlined;
              }
              callbacks.onSuccess({ ...response, data }, stats, ctx, details);
            },
          }
        : callbacks;
      // hls.js itself uses the default loader for playlists; its typings only name the base context.
      this.fallback.load(context, config, wrapped as unknown as LoaderCallbacks<LoaderContext>);
      this.context = context;
      this.stats = this.fallback.stats;
      return;
    }

    const request = ++this.request;
    const stats = freshStats();
    this.context = context;
    this.stats = stats;
    stats.loading.start = performance.now();
    fetchMasterPlaylist(context.url).then(
      (text) => {
        if (request !== this.request) return; // aborted or superseded
        stats.loading.first = stats.loading.end = performance.now();
        stats.loaded = stats.total = text.length;
        callbacks.onSuccess({ url: context.url, data: text }, stats, context, null);
      },
      (error: unknown) => {
        if (request !== this.request) return;
        const status = typeof error === "object" && error !== null && "status" in error ? Number(error.status) || 0 : 0;
        callbacks.onError({ code: status, text: error instanceof Error ? error.message : "manifest load failed" }, context, null, stats);
      },
    );
  }

  abort(): void {
    this.request += 1;
    this.stats.aborted = true;
    this.fallback.abort();
  }

  destroy(): void {
    this.abort();
    this.fallback.destroy();
    this.context = null;
  }
}
