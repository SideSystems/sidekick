import type {
  FragmentLoaderContext,
  HlsConfig,
  Loader,
  LoaderCallbacks,
  LoaderConfiguration,
  LoaderContext,
  LoaderOnProgress,
  LoaderStats,
} from "hls.js";

/**
 * A pause between chunks longer than this is the encoder, not the network:
 * data arrives in back-to-back reads (0–2 ms apart) and then waits for the
 * next frames. Slower than ~3 Mbit/s, a 16 kB read takes this long by itself.
 */
export const ENCODER_WAIT_MS = 40;

/**
 * hls.js hands data on in pieces of 128 kB: 0.13 s of 1080p60, but 1.5 s of 360p and more of audio only, which then reaches the
 * buffer in jumps that need a bigger latency to cover.
 */
const CHUNK_BYTES = 32 * 1024;

/**
 * Removes encoder waits from a load's timing by moving its start forward, so
 * `loaded / (now − start)` measures the network. Returns the new start.
 */
export function discountEncoderWait(start: number, lastChunkAt: number, now: number): number {
  const gap = now - lastChunkAt;
  return gap > ENCODER_WAIT_MS ? start + gap : start;
}

/**
 * Fragment loader for live-edge (IVS prefetch) segments. They're still being
 * encoded, so they arrive at the stream's own bitrate. hls.js would take that
 * as the bandwidth: auto quality could never pick a rendition at or above the
 * one playing (1080p60 needs ~9 Mbit/s, the sample says ~8.5), and its
 * emergency rule would switch down mid-segment. Discounting the encoder waits
 * gives ABR the real throughput.
 */
export class EncoderAwareFragmentLoader implements Loader<FragmentLoaderContext> {
  private readonly inner: Loader<LoaderContext>;

  constructor(config: HlsConfig) {
    this.inner = new config.loader(config);
  }

  get stats(): LoaderStats {
    return this.inner.stats;
  }

  get context(): FragmentLoaderContext | null {
    return this.inner.context as FragmentLoaderContext | null;
  }

  load(context: FragmentLoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<FragmentLoaderContext>): void {
    const { onProgress } = callbacks;
    let lastChunkAt = 0;
    const timed: LoaderOnProgress<FragmentLoaderContext> = (stats, ctx, data, response) => {
      const now = performance.now();
      // A retry restarts the timing; only gaps within this attempt count.
      if (lastChunkAt > 0 && lastChunkAt >= stats.loading.start) {
        const start = discountEncoderWait(stats.loading.start, lastChunkAt, now);
        stats.loading.first += start - stats.loading.start;
        stats.loading.start = start;
      }
      lastChunkAt = now;
      onProgress?.(stats, ctx, data, response);
    };
    // Same callback shapes; hls.js's own loaders are typed with the base context.
    this.inner.load(
      context,
      // Not finite (initialisation segments): handed on whole.
      Number.isFinite(config.highWaterMark) ? { ...config, highWaterMark: CHUNK_BYTES } : config,
      (onProgress ? { ...callbacks, onProgress: timed } : callbacks) as unknown as LoaderCallbacks<LoaderContext>,
    );
  }

  abort(): void {
    this.inner.abort();
  }

  destroy(): void {
    this.inner.destroy();
  }

  getCacheAge(): number | null {
    return this.inner.getCacheAge?.() ?? null;
  }

  getResponseHeader(name: string): string | null {
    return this.inner.getResponseHeader?.(name) ?? null;
  }
}
