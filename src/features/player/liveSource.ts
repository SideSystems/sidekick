import type { PlaybackState } from "./playbackSource";

const RELOAD_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000] as const;

/** One engine's loads. `close` it before the engine goes. */
export interface SourceConnection {
  /** Loads the stream's URL, once: a refetch returns a re-signed one, and loading each would interrupt playback. */
  start(url: string): void;
  /** The engine can't go on with its URL: loads a fresh one, waiting longer after each try that didn't play. */
  reload(): void;
  close(): void;
}

/** Where a live player's engines get their stream from. It outlives them, so a new engine doesn't start the waiting over. */
export class LiveSource {
  private attempt = 0;

  constructor(
    private readonly refetch: () => Promise<{ data?: PlaybackState | null }>,
    /** True while a reload is on its way; false when the stream turned out to be over. Playback starting is the caller's to see. */
    private readonly onReconnecting: (reconnecting: boolean) => void,
  ) {}

  /** The stream plays: the next failure is a new one. */
  played(): void {
    this.attempt = 0;
  }

  /** `playing`: the engine was taken over with its stream, so there is nothing to load. */
  connect(load: (url: string) => void, { playing = false } = {}): SourceConnection {
    let loaded = playing;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = (url: string) => {
      if (closed || loaded) return;
      loaded = true;
      load(url);
    };
    const reload = () => {
      if (closed) return;
      loaded = false;
      this.onReconnecting(true);
      const delay = RELOAD_BACKOFF_MS[Math.min(this.attempt, RELOAD_BACKOFF_MS.length - 1)];
      this.attempt += 1;
      timer = setTimeout(async () => {
        const { data } = await this.refetch();
        if (closed || loaded) return;
        if (data?.live && data.playbackUrl) start(data.playbackUrl);
        // The offline overlay takes over; the query polls for the stream going live.
        else if (data?.live === false) this.onReconnecting(false);
        else reload();
      }, delay);
    };
    return {
      start,
      reload,
      close: () => {
        closed = true;
        clearTimeout(timer);
      },
    };
  }
}
