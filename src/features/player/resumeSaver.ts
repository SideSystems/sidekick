import type { MediaPlayer } from "./mediaPlayer";
import { savePosition } from "./resumePosition";

const SAVE_EVERY_MS = 5_000;

/**
 * Remembers under `key` where the viewer is in a recording: every ~5 s while it plays, on pause, when the page goes away, and
 * when the returned function ends it. Not before it has really started, so the saved spot is not overwritten by 0.
 */
export function followResume(media: MediaPlayer, key: string): () => void {
  let last = 0;
  const save = () => {
    if (media.readyState >= 1 && media.currentTime > 0) savePosition(key, media.currentTime, media.duration);
  };
  const onTime = () => {
    if (Date.now() - last < SAVE_EVERY_MS) return;
    last = Date.now();
    save();
  };
  media.addEventListener("timeupdate", onTime);
  media.addEventListener("pause", save);
  window.addEventListener("beforeunload", save);
  return () => {
    save();
    media.removeEventListener("timeupdate", onTime);
    media.removeEventListener("pause", save);
    window.removeEventListener("beforeunload", save);
  };
}
