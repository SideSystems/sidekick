import Hls, { ErrorTypes, Events } from "hls.js";
import { useSettings } from "@/features/settings/settings";
import { pickLevel, type Quality, type QualityPreference } from "./hlsEngine";
import { allowsAnyOrigin, isPlainFile, vodLoaderConfig } from "./vodSource";

export interface HlsMediaOptions {
  src: string;
  /** Seconds. */
  startAt: number;
  /** Plays as soon as it can; on unless told otherwise. */
  autoplay?: boolean;
  onQualities(list: Quality[]): void;
  onLevel(level: number): void;
  onFailed(): void;
}

function labelFor(height: number, frameRate: number | undefined): string {
  const fps = frameRate ? Math.round(frameRate) : 0;
  return fps > 30 ? `${height}p${fps}` : `${height}p`;
}

/** Plays finite media (a recording, a clip) in `video`, in the preferred quality, until it is destroyed. */
export function loadHlsMedia(
  video: HTMLVideoElement,
  { src, startAt, autoplay = true, onQualities, onLevel, onFailed }: HlsMediaOptions,
): { setPreference(p: QualityPreference): void; destroy(): void } {
  const play = () => {
    if (autoplay) void video.play().catch(() => undefined);
  };
  // A Twitch or Medal clip, or a kappalol video. shortcut: one quality (the best), add a quality menu if anyone asks.
  if (isPlainFile(src)) {
    // With CORS on, the audio enhancer can still hear it.
    video.crossOrigin = allowsAnyOrigin(src) ? "anonymous" : null;
    video.src = src;
    if (startAt > 0) video.currentTime = startAt;
    video.addEventListener("error", onFailed);
    play();
    return {
      setPreference: () => undefined,
      destroy: () => {
        video.removeEventListener("error", onFailed);
        video.removeAttribute("src");
        video.load();
      },
    };
  }
  const instance = new Hls({
    enableWorker: true,
    maxBufferLength: 30,
    backBufferLength: 60,
    startLevel: -1,
    ...(startAt > 0 && { startPosition: startAt }),
    ...vodLoaderConfig(src),
  });
  let qualities: Quality[] = [];
  let mediaRecoveries = 0;
  instance.on(Events.MANIFEST_PARSED, (_event, data) => {
    qualities = data.levels
      .map((level, index) => ({ level: index, height: level.height, label: labelFor(level.height, level.frameRate) }))
      .filter((q) => q.height > 0)
      .sort((a, b) => b.height - a.height);
    onQualities(qualities);
    instance.loadLevel = pickLevel(qualities, useSettings.getState().quality);
    play();
  });
  instance.on(Events.LEVEL_SWITCHED, (_event, data) => onLevel(data.level));
  instance.on(Events.ERROR, (_event, data) => {
    if (!data.fatal) return;
    if (data.type === ErrorTypes.MEDIA_ERROR && mediaRecoveries++ < 2) instance.recoverMediaError();
    else onFailed();
  });
  instance.loadSource(src);
  instance.attachMedia(video);
  return {
    setPreference: (preference) => (instance.loadLevel = pickLevel(qualities, preference)),
    destroy: () => instance.destroy(),
  };
}
