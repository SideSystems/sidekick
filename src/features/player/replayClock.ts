import type { MediaPlayer } from "./mediaPlayer";
import type { PlaybackEngine } from "./playbackEngine";

/** The clock a chat replay follows: how fast it runs and when it moves (plays on, seeks). */
export interface ReplayClock {
  readonly rate: number;
  /** Calls `cb` as the playhead moves or jumps; returns the unsubscribe. */
  onTime(cb: () => void): () => void;
}

/** The clock of a `<video>`, or of what plays like one: its time updates, seeks and a newly loaded source. */
export function videoClock(media: MediaPlayer): ReplayClock {
  const events = ["timeupdate", "seeking", "seeked", "loadedmetadata"] as const;
  return {
    get rate() {
      return media.playbackRate;
    },
    onTime(cb) {
      for (const e of events) media.addEventListener(e, cb);
      return () => {
        for (const e of events) media.removeEventListener(e, cb);
      };
    },
  };
}

/** A live player's clock through its engine (the native player has no `<video>`). */
export function engineClock(engine: PlaybackEngine): ReplayClock {
  return {
    get rate() {
      return engine.rate;
    },
    onTime: (cb) => engine.on("time", cb),
  };
}
