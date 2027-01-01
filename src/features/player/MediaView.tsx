import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { mayHaveNativePlayers } from "@/app/openInApp";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { platform } from "@/lib/platform";
import { useAudioEnhancer, useNativeAudioEnhancer } from "./audioEnhancer";
import { chooseMediaKind, engineKnownNow, markNativePlayerFailed, nativePlayerAvailable, type EngineKind } from "./engineChoice";
import { loadHlsMedia } from "./hlsMedia";
import { keepInLoop, type LoopRange } from "./mediaLoop";
import type { MediaPlayer } from "./mediaPlayer";
import { MpvMedia, type VideoFit } from "./mpvMedia";
import type { Quality, QualityPreference } from "./playbackEngine";
import { VIDEO_FIT_CLASS } from "./PlayerControls";
import { useVideoHole, type HoleLevel } from "./videoHole";
import { allowsAnyOrigin } from "./vodSource";

export interface MediaViewProps {
  src: string;
  /** Seconds; read when `src` is opened. */
  startAt: number;
  /** Only for sources mpv may open in this stage. */
  native: boolean;
  /**
   * The player's box, the one with the controls: mpv's picture lies behind it, and it is cut around the mini player. It needs
   * `data-hole-path`. The view's own box when missing.
   */
  box?: HTMLElement | null;
  /** Whether it plays as soon as it is open (the default); read when `src` is opened. */
  autoplay?: boolean;
  /** Where the player lies: in the page (0) unless told otherwise. */
  level?: HoleLevel;
  loop?: LoopRange;
  /** How the picture fills the box; the "Video size" setting when missing. */
  fit?: VideoFit;
  /** False hides mpv's picture and leaves what covers the box to the page; it says nothing about playing. */
  shown?: boolean;
  /** What plays, again with every engine and every native source; null when it is gone. `video`: the `<video>`, if it is one. */
  onMedia(media: MediaPlayer | null, video: HTMLVideoElement | null): void;
  onQualities(list: Quality[]): void;
  onLevel(level: number): void;
  onFailed(): void;
  onClick?(): void;
  onDoubleClick?(): void;
}

export interface MediaViewHandle {
  setPreference(p: QualityPreference): void;
}

/** Where hls.js goes on for a native player that broke. */
export function fallbackStart(media: Pick<MediaPlayer, "currentTime" | "readyState">, startAt: number): number {
  return media.readyState === 0 ? startAt : media.currentTime;
}

/** Where to open a recording again that was to start at `startAt`. Until it has data there, a `<video>` says 0 instead of that. */
export function lastSpot(media: Pick<MediaPlayer, "currentTime" | "readyState"> | null, startAt: number): number {
  if (!media) return startAt;
  return media.currentTime || (media.readyState >= 2 ? 0 : startAt);
}

/** The picture of a recording or a clip: played by mpv where it can be, else by hls.js in a `<video>`. */
export function MediaView({ ref, ...props }: MediaViewProps & { ref?: Ref<MediaViewHandle> }) {
  const { src, native, box, level = 0, loop = null, shown = true, onClick, onDoubleClick } = props;
  // Read when something is opened or happens: a change of these alone reopens nothing.
  const latest = useRef(props);
  latest.current = props;

  // Which engine plays what mpv may open: read once (the setting applies to the next player); null while the backend is asked. Only
  // a window with a surface for them may have native players.
  const mayBeNative = native && mayHaveNativePlayers();
  const [choice, setChoice] = useState<EngineKind | null>(() => engineKnownNow({ platform, setting: useSettings.getState().videoEngine }));
  const kind = mayBeNative ? choice : "hls";
  useEffect(() => {
    if (kind !== null) return;
    let cancelled = false;
    void nativePlayerAvailable().then((nativeAvailable) => {
      if (cancelled) return;
      setChoice(chooseMediaKind({ platform, native: true, nativeAvailable, setting: useSettings.getState().videoEngine }));
    });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  // The last <video> is still known for a moment when mpv takes over, which must not be opened twice for it.
  const hlsVideo = kind === "hls" ? video : null;
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [mpv, setMpv] = useState<MpvMedia | null>(null);
  const loaded = useRef<{ setPreference(p: QualityPreference): void } | null>(null);
  useImperativeHandle(ref, () => ({ setPreference: (p) => loaded.current?.setPreference(p) }), []);
  /** Where hls.js takes `src` over from mpv. */
  const takeover = useRef<{ src: string; at: number; paused: boolean } | null>(null);

  // Layout effects: the parent listens to the new player before it can fire anything.
  useLayoutEffect(() => {
    if (!hlsVideo) return;
    latest.current.onMedia(hlsVideo, hlsVideo);
    return () => latest.current.onMedia(null, null);
  }, [hlsVideo]);

  useLayoutEffect(() => {
    const { startAt, autoplay = true } = latest.current;
    const callbacks = {
      onQualities: (list: Quality[]) => latest.current.onQualities(list),
      onLevel: (level: number) => latest.current.onLevel(level),
    };
    const onFailed = () => latest.current.onFailed();
    if (kind === "mpv") {
      const media = new MpvMedia({
        src,
        startAt,
        preference: useSettings.getState().quality,
        ...callbacks,
        onFatal: () => {
          markNativePlayerFailed();
          takeover.current = { src, at: fallbackStart(media, startAt), paused: media.staysPaused };
          setChoice("hls");
        },
      });
      if (!autoplay) media.pause();
      media.setLoop(latest.current.loop ?? null);
      media.addEventListener("error", onFailed);
      loaded.current = media;
      setMpv(media);
      latest.current.onMedia(media, null);
      return () => {
        media.destroy();
        loaded.current = null;
        setMpv(null);
        latest.current.onMedia(null, null);
        latest.current.onQualities([]);
      };
    }
    if (!hlsVideo) return;
    const from = takeover.current?.src === src ? takeover.current : { at: startAt, paused: !autoplay };
    const media = loadHlsMedia(hlsVideo, { src, startAt: from.at, autoplay: !from.paused, ...callbacks, onFailed });
    loaded.current = media;
    return () => {
      media.destroy();
      loaded.current = null;
      // Opened again later, it starts where the parent says.
      takeover.current = null;
      latest.current.onQualities([]);
    };
  }, [kind, src, hlsVideo]);

  // Without CORS a wired video would fall silent.
  useAudioEnhancer(allowsAnyOrigin(src) ? hlsVideo : null);
  useNativeAudioEnhancer(mpv);
  const videoFit = useSettings((s) => s.videoFit);
  const fit = props.fit ?? videoFit;
  useEffect(() => mpv?.setFit(fit), [mpv, fit]);
  const [startS, endS] = loop && loop !== "all" ? [loop.startS, loop.endS] : [null, null];
  useEffect(() => {
    const part = startS !== null && endS !== null ? { startS, endS } : null;
    mpv?.setLoop(part ?? (loop === "all" ? loop : null));
    if (hlsVideo && part) return keepInLoop(hlsVideo, part);
  }, [mpv, hlsVideo, loop === "all", startS, endS]);
  useVideoHole(box ?? slot, mpv && shown ? { player: mpv.player, radius: 0, z: level } : null);

  // mpv draws the picture under the page, behind this box.
  if (kind !== "hls") return <div ref={setSlot} onClick={onClick} onDoubleClick={onDoubleClick} className="size-full" />;
  return (
    <video
      ref={setVideo}
      playsInline
      loop={loop === "all"}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={cn("size-full", VIDEO_FIT_CLASS[fit])}
    />
  );
}
