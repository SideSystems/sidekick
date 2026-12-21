import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { useUi } from "@/app/ui";
import { useSettings } from "@/features/settings/settings";
import { LivePreview } from "@/features/home/LivePreview";
import { usePlayerDock } from "@/features/player/miniPlayer";

const HOVER_DELAY_MS = 700;
const TAKE_OVER = "bp-hover-preview";

// How many tiles are playing right now (one at most), so the big stream on Home can give way to it.
let playing = 0;
const listeners = new Set<() => void>();
function addPlaying(delta: number): void {
  playing += delta;
  listeners.forEach((listener) => listener());
}

/** True while a tile is playing its stream; the big stream on Home keeps quiet then. */
export function useTilePreviewPlaying(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => playing > 0,
  );
}

/**
 * A tile plays its stream while the pointer or the keyboard focus is on it. Spread `bind` on the tile's link and put `preview` inside
 * its (relative) thumbnail. Only one tile plays at a time. In Big Picture it is sharp and can have sound; in the normal window it is the
 * muted, lowest rendition, which is all a small thumbnail needs.
 */
export function useHoverPreview(slug: string): { bind: Record<string, () => void>; preview: ReactNode } {
  const bigPicture = useUi((s) => s.bigPicture);
  const miniPlaying = usePlayerDock((s) => s.slug !== null);
  const sound = useSettings((s) => s.bigPicturePreviewSound);
  const previewVolume = useSettings((s) => s.bigPicturePreviewVolume);
  const id = useId();
  const [hot, setHot] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onTakeOver = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setHot(false);
    };
    window.addEventListener(TAKE_OVER, onTakeOver);
    return () => window.removeEventListener(TAKE_OVER, onTakeOver);
  }, [id]);

  useEffect(() => {
    if (!hot) {
      setReady(false);
      return;
    }
    window.dispatchEvent(new CustomEvent(TAKE_OVER, { detail: id }));
    const timer = setTimeout(() => setReady(true), HOVER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hot, id]);

  // It counts as playing from the moment its video is on the tile until it goes.
  const counted = bigPicture && ready && !miniPlaying;
  useEffect(() => {
    if (!counted) return;
    addPlaying(1);
    return () => addPlaying(-1);
  }, [counted]);

  const on = () => setHot(true);
  const off = () => setHot(false);
  return {
    bind: { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off },
    // In Big Picture a stream already playing in the mini player keeps the speakers.
    preview:
      ready && !(bigPicture && miniPlaying) ? (
        <LivePreview
          slug={slug}
          minHeight={bigPicture ? 360 : undefined}
          maxHeight={bigPicture ? 720 : undefined}
          volume={bigPicture && sound ? previewVolume : 0}
        />
      ) : null,
  };
}
