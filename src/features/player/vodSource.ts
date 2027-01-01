import type { HlsConfig, Loader, LoaderCallbacks, LoaderConfiguration, LoaderContext, LoaderStats } from "hls.js";
import { call } from "@/lib/ipc";
import { MasterViaIpcLoader } from "./manifestLoader";

/** A source that plays as a plain file (a Twitch or Medal clip's mp4, a kappalol video, whose address has no extension) rather than through hls.js. */
export function isPlainFile(src: string): boolean {
  try {
    const url = new URL(src);
    return url.pathname.endsWith(".mp4") || url.hostname === "kappalol.com";
  } catch {
    return false;
  }
}

/** Whether the page may hear what it plays (audio enhancer, song recognition). Medal's CDN sends no CORS headers: with CORS on, its clips would not load at all. */
export function allowsAnyOrigin(src: string): boolean {
  return !src.startsWith("https://cdn.medal.tv/");
}

/** A Twitch past broadcast's master (Usher). Its playlists and segments send CORS headers for twitch.tv only. */
export function isTwitchVod(src: string): boolean {
  try {
    const url = new URL(src);
    return url.hostname === "usher.ttvnw.net" && url.pathname.startsWith("/vod/");
  } catch {
    return false;
  }
}

/** Kick's signed manifest of a recording. It sends no CORS headers for `tauri://localhost`, the app's origin on Linux and macOS. */
export function isKickSignedVod(src: string): boolean {
  try {
    const url = new URL(src);
    return url.hostname === "web.kick.com" && url.pathname === "/api/v1/stream/manifest.m3u8";
  } catch {
    return false;
  }
}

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

/** Loads a Twitch past broadcast's master, playlists and segments through the native layer (twitch_vod_fetch). */
class NativeVodLoader implements Loader<LoaderContext> {
  context: LoaderContext | null = null;
  stats: LoaderStats = freshStats();
  private request = 0;

  load(context: LoaderContext, _config: LoaderConfiguration, callbacks: LoaderCallbacks<LoaderContext>): void {
    const request = ++this.request;
    const stats = freshStats();
    this.context = context;
    this.stats = stats;
    stats.loading.start = performance.now();
    call<ArrayBuffer>("twitch_vod_fetch", { url: context.url }).then(
      (bytes) => {
        if (request !== this.request) return; // aborted or superseded
        stats.loading.first = stats.loading.end = performance.now();
        stats.loaded = stats.total = bytes.byteLength;
        const data = context.responseType === "arraybuffer" ? bytes : new TextDecoder().decode(bytes);
        callbacks.onSuccess({ url: context.url, data }, stats, context, null);
      },
      (error: unknown) => {
        if (request !== this.request) return;
        const status = typeof error === "object" && error !== null && "status" in error ? Number(error.status) || 0 : 0;
        callbacks.onError({ code: status, text: error instanceof Error ? error.message : "load failed" }, context, null, stats);
      },
    );
  }

  abort(): void {
    this.request += 1;
    this.stats.aborted = true;
  }

  destroy(): void {
    this.abort();
    this.context = null;
  }
}

/**
 * hls.js settings a source needs beyond the defaults: a Twitch past broadcast loads everything natively,
 * a signed Kick recording only its master (its playlists and segments allow any origin).
 */
export function vodLoaderConfig(src: string): Partial<HlsConfig> {
  if (isTwitchVod(src)) return { loader: NativeVodLoader as unknown as HlsConfig["loader"] };
  if (isKickSignedVod(src)) return { pLoader: MasterViaIpcLoader as unknown as HlsConfig["pLoader"], lowLatencyMode: false };
  return {};
}
