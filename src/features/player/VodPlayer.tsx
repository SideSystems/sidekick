import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useAudioEnhancer } from "./audioEnhancer";
import { hotkeyPressed } from "@/app/hotkeys";
import { useUi } from "@/app/ui";
import { playerVerticalNav, seekSeconds } from "@/features/bigpicture/playerNav";
import Hls, { ErrorTypes, Events } from "hls.js";
import { PictureInPicture2, RotateCcw, RotateCw } from "lucide-react";
import { Clapperboard } from "@/components/animate-ui/icons/clapperboard";
import { Maximize } from "@/components/animate-ui/icons/maximize";
import { Minimize } from "@/components/animate-ui/icons/minimize";
import { Pause } from "@/components/animate-ui/icons/pause";
import { Play } from "@/components/animate-ui/icons/play";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { usePlaybackStats } from "./playbackStats";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { enterVideoFullscreen, exitVideoFullscreen } from "./fullscreen";
import { resumePosition, savePosition } from "./resumePosition";
import { pickLevel, type Quality, type QualityPreference } from "./hlsEngine";
import { PlayerOsd, type OsdEvent } from "./PlayerOsd";
import { BigPictureSong } from "@/features/bigpicture/BigPictureSong";
import { useNowPlayingDemo } from "@/features/integrations/nowPlayingDemo";
import { TimelinePreview } from "./TimelinePreview";
import type { Storyboard } from "@/kick/unofficial/channelMedia";
import { PlayerHelp } from "@/features/bigpicture/BigPictureHelp";
import { ShazamMenu } from "./ShazamMenu";
import { steppedVolume } from "./volumeStep";
import {
  AudioEnhancerToggle,
  ICON_BUTTON,
  QualityMenu,
  SpeedMenu,
  TheaterToggle,
  useVideoFitClass,
  VideoFitToggle,
  VolumeControl,
  type OwnVolume,
} from "./PlayerControls";
import { t } from "@/i18n";
import { isMp4, vodLoaderConfig } from "./vodSource";

const CONTROLS_IDLE_MS = 2_500;
const SEEK_STEP_S = 10;

function labelFor(height: number, frameRate: number | undefined): string {
  const fps = frameRate ? Math.round(frameRate) : 0;
  return fps > 30 ? `${height}p${fps}` : `${height}p`;
}

/**
 * Player for recordings and clips (HLS from Kick's VOD and clip hosts): seek
 * bar, time, quality, volume, picture in picture and fullscreen. Volume and
 * quality preference are shared with the live player.
 */
export function VodPlayer({
  src,
  title,
  top,
  onVideo,
  resumeKey,
  leftLive = 0,
  startAt,
  ownSound = false,
  duckable = !ownSound,
  onClip,
  overlay,
  aboveSeek,
  storyboard = null,
}: {
  /** Kick's seek previews of the recording, shown at once while the timeline preview's own picture catches up. */
  storyboard?: Storyboard | null;
  /** Shown at the right above the seek bar, with the controls. */
  aboveSeek?: ReactNode;
  /** A layer over the top of the picture that comes and goes with the controls. */
  overlay?: ReactNode;
  /** Shows the Clip button; gets the seconds into the recording where the viewer is, and its length. */
  onClip?(seconds: number, duration: number): void;
  /** Volume and mute of this player alone (clips): they start from the app's but never write back, so the stream is left alone. */
  ownSound?: boolean;
  /** Goes quiet while a clip plays over it. On for all but `ownSound` players, as the clip itself is one. */
  duckable?: boolean;
  src: string;
  title: string;
  top?: ReactNode;
  onVideo?(video: HTMLVideoElement | null): void;
  /** Remembers where the viewer stopped under this key and starts from there next time (recordings, not clips). */
  resumeKey?: string;
  /** Seconds in where the viewer left the live stream: the start of a recording not opened before. Read once. */
  leftLive?: number;
  /** Seconds to start at instead of the remembered spot (a clip's moment). */
  startAt?: number;
}) {
  const bigPicture = useUi((s) => s.bigPicture);
  const settingsVolume = useSettings((s) => s.volume);
  const settingsMuted = useSettings((s) => s.muted);
  const [own, setOwn] = useState(() => ({ volume: settingsVolume, muted: settingsMuted }));
  const volume = ownSound ? own.volume : settingsVolume;
  const muted = ownSound ? own.muted : settingsMuted;
  const ownVolume: OwnVolume | undefined = ownSound ? { ...own, set: (v, m) => setOwn({ volume: v, muted: m }) } : undefined;
  // A recording under an open clip goes quiet like the live stream.
  const ducked = usePlaybackStats((s) => s.ducked) && duckable;
  const silenced = usePlaybackStats((s) => s.silenced);
  const setSound = (v: number, m: boolean) => (ownSound ? setOwn({ volume: v, muted: m }) : updateSettings({ volume: v, muted: m }));
  const fitClass = useVideoFitClass();
  const containerRef = useRef<HTMLDivElement>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  useEffect(() => onVideo?.(video), [video, onVideo]);
  useAudioEnhancer(video);
  const [hls, setHls] = useState<Hls | null>(null);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [leftLiveOnce] = useState(leftLive);
  /** Where playback picked up, marked on the seek bar; 0 for none. */
  const [resumedAt, setResumedAt] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [osd, setOsd] = useState<OsdEvent | null>(null);
  // A recording has no streamer listening to anything; only the made-up test song (Settings → Big Picture → Player) shows here.
  const demoSong = useNowPlayingDemo();
  const songPlace = useSettings((s) => s.bigPictureNowPlaying);
  const songSide = useSettings((s) => s.bigPictureNowPlayingSide);
  const osdId = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!video) return;
    setFailed(false);
    const start = startAt ?? (resumeKey ? resumePosition(resumeKey, leftLiveOnce) : 0);
    setResumedAt(startAt === undefined ? start : 0);
    // A Twitch clip is a plain mp4. shortcut: one quality (the best), add a quality menu if anyone asks.
    if (isMp4(src)) {
      // Its CDN allows any origin: with CORS on, the audio enhancer can still hear it.
      video.crossOrigin = "anonymous";
      video.src = src;
      if (start > 0) video.currentTime = start;
      const onError = () => setFailed(true);
      video.addEventListener("error", onError);
      void video.play().catch(() => undefined);
      return () => {
        video.removeEventListener("error", onError);
        video.removeAttribute("src");
        video.load();
      };
    }
    const instance = new Hls({
      enableWorker: true,
      maxBufferLength: 30,
      backBufferLength: 60,
      startLevel: -1,
      ...(start > 0 && { startPosition: start }),
      ...vodLoaderConfig(src),
    });
    let mediaRecoveries = 0;
    instance.on(Events.MANIFEST_PARSED, (_event, data) => {
      const list = data.levels
        .map((level, index) => ({ level: index, height: level.height, label: labelFor(level.height, level.frameRate) }))
        .filter((q) => q.height > 0)
        .sort((a, b) => b.height - a.height);
      setQualities(list);
      instance.loadLevel = pickLevel(list, useSettings.getState().quality);
      void video.play().catch(() => undefined);
    });
    instance.on(Events.LEVEL_SWITCHED, (_event, data) => setPlayingLevel(data.level));
    instance.on(Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      if (data.type === ErrorTypes.MEDIA_ERROR && mediaRecoveries++ < 2) instance.recoverMediaError();
      else setFailed(true);
    });
    instance.loadSource(src);
    instance.attachMedia(video);
    setHls(instance);
    return () => {
      instance.destroy();
      setHls(null);
      setQualities([]);
    };
  }, [video, src, attempt, resumeKey, startAt, leftLiveOnce]);

  // Saved every ~5 s while playing, and on pause and leaving. Not before the video has really started, so the saved spot is not overwritten by 0.
  useEffect(() => {
    if (!video || !resumeKey) return;
    let last = 0;
    const save = () => {
      if (video.readyState >= 1 && video.currentTime > 0) savePosition(resumeKey, video.currentTime, video.duration);
    };
    const onTime = () => {
      if (Date.now() - last < 5_000) return;
      last = Date.now();
      save();
    };
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", save);
    window.addEventListener("beforeunload", save);
    return () => {
      save();
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", save);
      window.removeEventListener("beforeunload", save);
    };
  }, [video, resumeKey]);

  // Re-applied after each (re)load of the source, which can reset the rate.
  useEffect(() => {
    if (!video) return;
    video.playbackRate = speed;
    video.addEventListener("loadedmetadata", () => (video.playbackRate = speed), { once: true });
  }, [video, speed, src, attempt]);

  useEffect(() => {
    if (!video) return;
    video.volume = volume;
    video.muted = muted || ducked || silenced;
  }, [video, volume, muted, ducked, silenced]);

  useEffect(() => {
    if (!video) return;
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    const onWaiting = () => setWaiting(true);
    const onPlaying = () => setWaiting(false);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onPlaying);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onPlaying);
    };
  }, [video]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      clearTimeout(idleTimer.current);
    };
  }, []);

  const wasFullscreen = useRef(false);
  useEffect(() => {
    if (wasFullscreen.current && !fullscreen) void exitVideoFullscreen();
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);

  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (container) void (fullscreen ? exitVideoFullscreen() : enterVideoFullscreen(container));
  };
  const togglePlay = () => {
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };
  const revealControls = () => {
    setControlsVisible(true);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_IDLE_MS);
  };
  const choose = useCallback(
    (value: QualityPreference) => {
      if (hls) hls.loadLevel = pickLevel(qualities, value);
    },
    [hls, qualities],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (playerVerticalNav(event, containerRef.current)) return;
    // Big Picture: Ctrl + arrows is volume (up, down) and time (left, right) wherever the focus is in the player.
    if (bigPicture && video && !event.defaultPrevented && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const next = steppedVolume(muted ? 0 : volume, event.key === "ArrowUp" ? 1 : -1);
        setSound(next, next === 0);
        setOsd({ id: ++osdId.current, kind: "volume", volume: next, muted: next === 0 });
        revealControls();
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const seconds = seekSeconds(event, SEEK_STEP_S);
        video.currentTime = Math.max(
          0,
          Math.min(video.duration || 0, video.currentTime + (event.key === "ArrowRight" ? seconds : -seconds)),
        );
        setOsd({ id: ++osdId.current, kind: "seek", seconds: event.key === "ArrowRight" ? seconds : -seconds });
        revealControls();
        return;
      }
    }
    if (!video || event.target !== event.currentTarget) return;
    const hotkey = hotkeyPressed(event);
    if (event.key === " " || hotkey === "play") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const seconds = seekSeconds(event, SEEK_STEP_S);
      const step = event.key === "ArrowRight" ? seconds : -seconds;
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + step));
      setOsd({ id: ++osdId.current, kind: "seek", seconds: step });
      // Big Picture: winding the time moves to the seek bar, which then stays on screen while you keep going.
      if (bigPicture) containerRef.current?.querySelector<HTMLElement>("[data-player-timeline]")?.focus();
    } else if (hotkey === "mute") {
      setSound(volume, !muted);
      setOsd({ id: ++osdId.current, kind: "volume", volume, muted: !muted });
    } else if (hotkey === "fullscreen") {
      toggleFullscreen();
    }
    revealControls();
  };

  const [focusOnControls, setFocusOnControls] = useState(false);
  const showControls = controlsVisible || paused || menuOpen || (bigPicture && focusOnControls);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      data-bp-own-arrows={bigPicture ? "" : undefined}
      data-bp-land={bigPicture ? "" : undefined}
      onFocus={
        bigPicture
          ? (event) => {
              revealControls();
              setFocusOnControls(event.target !== event.currentTarget);
            }
          : undefined
      }
      onBlur={bigPicture ? () => setFocusOnControls(false) : undefined}
      onMouseMove={revealControls}
      onMouseLeave={() => setControlsVisible(false)}
      className={cn("relative size-full overflow-hidden bg-black outline-none", !showControls && "cursor-none")}
      aria-label={title}
    >
      <video ref={setVideo} playsInline onClick={togglePlay} onDoubleClick={toggleFullscreen} className={cn("size-full", fitClass)} />

      {failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
          <p className="text-[0.8125rem] font-semibold text-paper">{t("This video couldn't play")}</p>
          <p className="text-xs text-fog">{t("Kick may have removed it, or the connection dropped.")}</p>
          <Button size="sm" className="mt-1" onClick={() => setAttempt((n) => n + 1)}>
            {t("Try again")}
          </Button>
        </div>
      ) : (
        waiting &&
        !paused && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
          </div>
        )
      )}

      <PlayerOsd event={osd} />

      {bigPicture && demoSong && songPlace !== "controls" && (
        <div
          data-bp-skip
          className={cn(
            "absolute z-10 transition-[bottom] duration-500 ease-[var(--ease-out-quick)] [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]",
            songSide === "right" ? "right-8" : "left-8",
            showControls ? "bottom-[8.75rem]" : "bottom-8",
          )}
        >
          <BigPictureSong slug="" />
        </div>
      )}

      {overlay && (
        // The caller's own layer over the top of the picture (the clip window's bar), shown and hidden with the controls.
        <div
          className={cn(
            "absolute inset-x-0 top-0 z-10 transition-opacity duration-200 ease-out-quick",
            showControls ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          {overlay}
        </div>
      )}

      {bigPicture && top && (
        <div
          data-player-top
          className={cn(
            "absolute inset-x-0 top-0 flex items-start gap-5 bg-gradient-to-b from-black/90 via-black/60 to-transparent px-8 pt-6 pb-28 [text-shadow:0_1px_8px_rgb(0_0_0/0.6)] transition-opacity duration-200",
            showControls ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          {top}
        </div>
      )}

      {video && !failed && (
        <div
          data-player-controls
          className={cn(
            "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pt-14 pb-3 transition-opacity duration-150",
            showControls ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          {aboveSeek && <div className="mb-2.5 flex justify-end">{aboveSeek}</div>}
          <SeekBar video={video} src={src} storyboard={storyboard} mark={resumedAt} />
          <div className="mt-1.5 flex items-center gap-1">
            <button type="button" className={ICON_BUTTON} onClick={togglePlay} aria-label={paused ? t("Play") : t("Pause")}>
              {paused ? (
                <Play animateOnHover animateOnTap className="size-[18px] fill-current" />
              ) : (
                <Pause animateOnHover animateOnTap className="size-[18px] fill-current" />
              )}
            </button>
            {([-SEEK_STEP_S, SEEK_STEP_S] as const).map((step) => {
              const label = step < 0 ? t("Back {count} s", { count: SEEK_STEP_S }) : t("Forward {count} s", { count: SEEK_STEP_S });
              const Icon = step < 0 ? RotateCcw : RotateCw;
              return (
                <button
                  key={step}
                  type="button"
                  className={cn(ICON_BUTTON, "relative")}
                  aria-label={label}
                  title={label}
                  onClick={() => {
                    video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + step));
                    setOsd({ id: ++osdId.current, kind: "seek", seconds: step });
                  }}
                >
                  <Icon className="size-[22px]" strokeWidth={1.75} />
                  <span
                    aria-hidden
                    className="absolute translate-y-px text-[0.4375rem] leading-none font-bold [text-box:trim-both_cap_alphabetic]"
                  >
                    {SEEK_STEP_S}
                  </span>
                </button>
              );
            })}
            <VolumeControl own={ownVolume} />
            <AudioEnhancerToggle />
            <TimeLabel video={video} />
            {bigPicture && demoSong && songPlace === "controls" && (
              <div data-bp-skip className="ml-3 flex min-w-0 shrink [&>*]:max-w-full">
                <BigPictureSong slug="" compact />
              </div>
            )}
            <div className="flex-1" />
            {bigPicture && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} video={video} />}
            <SpeedMenu speed={speed} onChoose={setSpeed} onMenuOpenChange={setMenuOpen} />
            <QualityMenu qualities={qualities} playingLevel={playingLevel} onChoose={choose} onMenuOpenChange={setMenuOpen} />
            {onClip && (
              <button
                type="button"
                className={ICON_BUTTON}
                aria-label={t("Create clip")}
                title={t("Create clip")}
                onClick={() => {
                  video.pause();
                  onClip(video.currentTime, video.duration || 0);
                }}
              >
                <Clapperboard animateOnHover animateOnTap className="size-[18px]" />
              </button>
            )}
            {!bigPicture && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} video={video} />}
            {bigPicture && <PlayerHelp buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} />}
            <VideoFitToggle />
            <TheaterToggle />
            {document.pictureInPictureEnabled && (
              <button
                type="button"
                className={ICON_BUTTON}
                aria-label={t("Picture in picture")}
                title={t("Picture in picture")}
                onClick={() =>
                  void (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(
                    () => undefined,
                  )
                }
              >
                <PictureInPicture2 className="size-[18px]" />
              </button>
            )}
            <button
              type="button"
              className={ICON_BUTTON}
              aria-label={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
              title={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
              onClick={toggleFullscreen}
            >
              {fullscreen ? (
                <Minimize animateOnHover animateOnTap className="size-[18px]" />
              ) : (
                <Maximize animateOnHover animateOnTap className="size-[18px]" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Re-renders on the video's own clock (timeupdate, ~4×/s), not a timer. */
function useMediaTime(video: HTMLVideoElement) {
  const [, rerender] = useState(0);
  useEffect(() => {
    const update = () => rerender((n) => n + 1);
    const events = ["timeupdate", "durationchange", "progress", "seeking"] as const;
    for (const e of events) video.addEventListener(e, update);
    return () => {
      for (const e of events) video.removeEventListener(e, update);
    };
  }, [video]);
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const { buffered } = video;
  const bufferedEnd = buffered.length > 0 ? buffered.end(buffered.length - 1) : 0;
  return { current: video.currentTime, duration, bufferedEnd };
}

function TimeLabel({ video }: { video: HTMLVideoElement }) {
  const { current, duration } = useMediaTime(video);
  return (
    <span className="ml-2 font-mono text-xs text-paper/90 tabular">
      {formatDuration(current)} <span className="text-paper/50">/ {formatDuration(duration)}</span>
    </span>
  );
}

/** Click or drag to seek; hovering shows the time under the pointer. */
function SeekBar({
  video,
  src,
  storyboard,
  mark,
}: {
  video: HTMLVideoElement;
  src: string;
  storyboard: Storyboard | null;
  /** Seconds where the viewer stopped last time; 0 for none. */
  mark: number;
}) {
  const bigPicture = useUi((s) => s.bigPicture);
  const { current, duration, bufferedEnd } = useMediaTime(video);
  const trackRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  // Don't spin up a second HLS preview pipeline on every VOD until the user actually hovers or seeks.
  const [warm, setWarm] = useState(false);
  // Big Picture: the keys wind the time, and the picture follows for a moment after each press.
  const [keying, setKeying] = useState(false);
  const keyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(keyTimer.current), []);

  const ratioAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag(ratioAt(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!warm) setWarm(true);
    const ratio = ratioAt(event.clientX);
    setHover(ratio);
    if (drag !== null) setDrag(ratio);
  };
  const onPointerUp = () => {
    if (drag !== null && duration) video.currentTime = drag * duration;
    setDrag(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const seconds = seekSeconds(event, SEEK_STEP_S);
    const step = event.key === "ArrowRight" ? seconds : -seconds;
    video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + step));
    if (!warm) setWarm(true);
    setKeying(true);
    clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => setKeying(false), 1_400);
  };

  const played = drag ?? (duration ? current / duration : 0);
  const loaded = duration ? Math.min(1, bufferedEnd / duration) : 0;
  const preview = drag ?? hover;
  const framed = preview ?? (bigPicture && keying && duration > 0 ? played : null);

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={bigPicture ? 0 : -1}
      data-player-timeline
      onKeyDown={onKeyDown}
      aria-label={t("Seek")}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(current)}
      aria-valuetext={formatDuration(current)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => setHover(null)}
      className="group/seek relative flex h-4 cursor-pointer items-center outline-none"
    >
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-100 group-hover/seek:h-1.5 group-focus-visible/seek:h-2">
        <div className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${loaded * 100}%` }} />
        <div className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${played * 100}%` }} />
      </div>
      {mark > 0 && duration > 0 && (
        <span
          role="img"
          aria-label={t("You stopped here")}
          title={t("You stopped here")}
          className="absolute h-3 w-1 -translate-x-1/2 rounded-full bg-paper shadow ring-1 ring-black/50"
          style={{ left: `${Math.min(1, mark / duration) * 100}%` }}
        />
      )}
      <span
        className={cn(
          "pointer-events-none absolute size-3 -translate-x-1/2 rounded-full bg-signal shadow transition-transform duration-100",
          drag !== null ? "scale-100" : "scale-0 group-hover/seek:scale-100 group-focus-visible/seek:scale-150",
        )}
        style={{ left: `${played * 100}%` }}
      />
      {warm && duration > 0 && (
        <TimelinePreview
          src={src}
          storyboard={storyboard}
          time={(framed ?? 0) * duration}
          x={(framed ?? 0) * (trackRef.current?.clientWidth ?? 0)}
          trackWidth={trackRef.current?.clientWidth ?? 0}
          active={framed !== null}
        />
      )}
    </div>
  );
}
