import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { hotkeyPressed } from "@/app/hotkeys";
import { useUi } from "@/app/ui";
import { playerVerticalNav, seekSeconds } from "@/features/bigpicture/playerNav";
import { PictureInPicture2, RotateCcw, RotateCw } from "lucide-react";
import { Clapperboard } from "@/components/animate-ui/icons/clapperboard";
import { Maximize } from "@/components/animate-ui/icons/maximize";
import { Minimize } from "@/components/animate-ui/icons/minimize";
import { Pause } from "@/components/animate-ui/icons/pause";
import { Play } from "@/components/animate-ui/icons/play";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { formatDuration, formatMoment } from "@/lib/format";
import { setMediaSound } from "./audioEnhancer";
import { usePlaybackStats } from "./playbackStats";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useVideoFullscreen } from "./useVideoFullscreen";
import { useIdleControls } from "./useIdleControls";
import { resumePosition } from "./resumePosition";
import { followResume } from "./resumeSaver";
import { mpvMayPlay, retryPlayback, retryWithoutMpv } from "./retryPlayback";
import { useBoxTime } from "@/features/supporters/boxTime";
import { keepScreenOn } from "./screenLock";
import type { Quality, QualityPreference } from "./hlsEngine";
import { seekBy, type MediaPlayer } from "./mediaPlayer";
import { lastSpot, MediaView, type MediaViewHandle } from "./MediaView";
import { PlayerOsd, type OsdEvent } from "./PlayerOsd";
import { BigPictureSong } from "@/features/bigpicture/BigPictureSong";
import { useNowPlayingDemo } from "@/features/integrations/nowPlayingDemo";
import { TimelinePreview } from "./TimelinePreview";
import type { Storyboard } from "@/kick/unofficial/channelMedia";
import { PlayerHelp } from "@/features/bigpicture/BigPictureHelp";
import { ShazamMenu } from "./ShazamMenu";
import { songSource } from "./songSource";
import type { HoleLevel } from "./videoHole";
import { steppedVolume } from "./volumeStep";
import { allowsAnyOrigin } from "./vodSource";
import {
  AudioEnhancerToggle,
  ICON_BUTTON,
  QualityMenu,
  SpeedMenu,
  TheaterToggle,
  VideoFitToggle,
  VolumeControl,
  type OwnVolume,
} from "./PlayerControls";
import { t } from "@/i18n";

const SEEK_STEP_S = 10;

/**
 * Player for recordings and clips (HLS from Kick's VOD and clip hosts), in mpv or a `<video>` (MediaView): seek bar, time,
 * quality, volume, picture in picture and fullscreen. Volume and quality preference are shared with the live player.
 */
export function VodPlayer({
  src,
  title,
  top,
  onMedia,
  native = false,
  level,
  onRetry,
  resumeKey,
  leftLive = 0,
  startAt,
  liveSince = null,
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
  /** What plays, null while nothing does. */
  onMedia?(media: MediaPlayer | null): void;
  /** mpv may play it, where there is one (Kick's recordings, clips). */
  native?: boolean;
  /** Where it lies, for mpv's picture: in the page unless told otherwise. */
  level?: HoleLevel;
  /** Looks up a fresh address before "Try again" opens the player once more; it arrives as `src`. */
  onRetry?(): Promise<unknown>;
  /** Remembers where the viewer stopped under this key and starts from there next time (recordings, not clips). */
  resumeKey?: string;
  /** Seconds in where the viewer left the live stream: the start of a recording not opened before. Read once. */
  leftLive?: number;
  /** Seconds to start at instead of the remembered spot (a clip's moment). */
  startAt?: number;
  /** When the stream in the recording began (ms): the time of day at the viewer's place shows beside the position. */
  liveSince?: number | null;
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
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [media, setMedia] = useState<MediaPlayer | null>(null);
  /** `media` when it is a `<video>`, for the browser's picture in picture; null with mpv. */
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const inMpv = media !== null && video === null;
  const song = songSource(media, allowsAnyOrigin(src) ? video : null);
  useEffect(() => onMedia?.(media), [media, onMedia]);
  const view = useRef<MediaViewHandle>(null);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** A fresh address is on its way: nothing plays until then. */
  const [retrying, setRetrying] = useState(false);
  /** The addresses mpv could not open. */
  const [mpvFailed, setMpvFailed] = useState<readonly string[]>([]);
  /** Where the source is opened. */
  const [start, setStart] = useState(() => startAt ?? (resumeKey ? resumePosition(resumeKey, leftLive) : 0));
  /** A recording opened again goes on where it was. */
  const goOn = () => {
    if (resumeKey) setStart(lastSpot(media, start));
  };
  const [openedSrc, setOpenedSrc] = useState(src);
  if (src !== openedSrc) {
    setOpenedSrc(src);
    setFailed(false);
    goOn();
  }
  const { fullscreen, toggleFullscreen } = useVideoFullscreen(() => container);
  const { controlsVisible, revealControls, hideControls } = useIdleControls(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [osd, setOsd] = useState<OsdEvent | null>(null);
  // A recording has no streamer listening to anything; only the made-up test song (Settings → Big Picture → Player) shows here.
  const demoSong = useNowPlayingDemo();
  const songPlace = useSettings((s) => s.bigPictureNowPlaying);
  const songSide = useSettings((s) => s.bigPictureNowPlayingSide);
  const osdId = useRef(0);

  useEffect(() => (media && resumeKey ? followResume(media, resumeKey) : undefined), [media, resumeKey]);

  // Re-applied after each (re)load of the source, which can reset the rate.
  useEffect(() => {
    if (!media) return;
    const apply = () => {
      media.playbackRate = speed;
    };
    apply();
    media.addEventListener("loadedmetadata", apply);
    return () => media.removeEventListener("loadedmetadata", apply);
  }, [media, speed]);

  useEffect(() => {
    if (media) setMediaSound(media, { volume, muted: muted || ducked || silenced });
  }, [media, volume, muted, ducked, silenced]);

  useEffect(() => {
    if (!media) return;
    setPaused(media.paused);
    setWaiting(media.readyState < 3);
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    const onWaiting = () => setWaiting(true);
    const onPlaying = () => setWaiting(false);
    media.addEventListener("play", onPlay);
    media.addEventListener("pause", onPause);
    media.addEventListener("waiting", onWaiting);
    media.addEventListener("playing", onPlaying);
    media.addEventListener("canplay", onPlaying);
    return () => {
      media.removeEventListener("play", onPlay);
      media.removeEventListener("pause", onPause);
      media.removeEventListener("waiting", onWaiting);
      media.removeEventListener("playing", onPlaying);
      media.removeEventListener("canplay", onPlaying);
    };
  }, [media]);

  useBoxTime(!paused && !failed, "player");
  useEffect(() => (inMpv && !paused && !failed ? keepScreenOn() : undefined), [inMpv, paused, failed]);

  const togglePlay = () => {
    if (!media) return;
    if (media.paused) void media.play().catch(() => undefined);
    else media.pause();
  };
  const tryAgain = () => {
    goOn();
    if (media && retryWithoutMpv(inMpv, media)) setMpvFailed((failed) => [...failed, src]);
    setFailed(false);
    setRetrying(true);
    void retryPlayback(onRetry, () => {
      setRetrying(false);
      setAttempt((n) => n + 1);
    });
  };
  const choose = (value: QualityPreference) => view.current?.setPreference(value);

  const stepVolume = (direction: 1 | -1) => {
    const next = steppedVolume(muted ? 0 : volume, direction);
    setSound(next, next === 0);
    setOsd({ id: ++osdId.current, kind: "volume", volume: next, muted: next === 0 });
  };

  /**
   * The keys work with the pointer over the video (a click to focus it would pause it), also after a button beside it was used. Fields,
   * menus and dialogs keep them, and so does Big Picture, where the focus is what the user moves.
   */
  const takeKeys = () => {
    const active = document.activeElement;
    if (!container || container.contains(active)) return;
    if (active && active !== document.body) {
      if (bigPicture || active.closest("input, textarea, select, iframe, [contenteditable], [role=dialog], [role=menu]")) return;
    }
    container.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (playerVerticalNav(event, container)) return;
    // Big Picture: Ctrl + arrows is volume (up, down) and time (left, right) wherever the focus is in the player.
    if (bigPicture && media && !event.defaultPrevented && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        stepVolume(event.key === "ArrowUp" ? 1 : -1);
        revealControls();
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const seconds = seekSeconds(event, SEEK_STEP_S);
        const step = event.key === "ArrowRight" ? seconds : -seconds;
        seekBy(media, step);
        setOsd({ id: ++osdId.current, kind: "seek", seconds: step });
        revealControls();
        return;
      }
    }
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    // Volume also from a focused button, as in the live player; the sliders take their arrows first, and in an open menu they do nothing.
    if (media && !bigPicture && plain && !event.defaultPrevented && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      const target = event.target as Element;
      if (!event.currentTarget.contains(target) || target.closest("[data-player-popout]")) return;
      event.preventDefault();
      stepVolume(event.key === "ArrowUp" ? 1 : -1);
      revealControls();
      return;
    }
    if (!media || event.target !== event.currentTarget) return;
    const hotkey = hotkeyPressed(event);
    if (event.key === " " || hotkey === "play") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const seconds = seekSeconds(event, SEEK_STEP_S);
      const step = event.key === "ArrowRight" ? seconds : -seconds;
      seekBy(media, step);
      setOsd({ id: ++osdId.current, kind: "seek", seconds: step });
      // Big Picture: winding the time moves to the seek bar, which then stays on screen while you keep going.
      if (bigPicture) container?.querySelector<HTMLElement>("[data-player-timeline]")?.focus();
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
      ref={setContainer}
      // Its black ground goes see-through while mpv draws under it (index.css); a <video> keeps it around the picture.
      data-hole-path={inMpv ? "" : undefined}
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
      onMouseEnter={takeKeys}
      onMouseMove={revealControls}
      onMouseLeave={hideControls}
      className={cn("relative size-full overflow-hidden bg-black outline-none", !showControls && "cursor-none")}
      aria-label={title}
    >
      {!retrying && (
        <MediaView
          key={attempt}
          ref={view}
          src={src}
          startAt={start}
          native={native && mpvMayPlay(src, mpvFailed)}
          box={container}
          level={level}
          onMedia={(next, element) => {
            // Broken, and another player takes its place: that one may break too before it gets anywhere.
            if (!next) goOn();
            setMedia(next);
            setVideo(element);
          }}
          onQualities={setQualities}
          onLevel={setPlayingLevel}
          onFailed={() => setFailed(true)}
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
        />
      )}

      {failed ? (
        <div
          className={cn(
            "absolute inset-0 flex flex-col items-center justify-center gap-2 text-center",
            // What mpv showed last, or nothing at all, would be behind the text.
            inMpv && "bg-black",
          )}
        >
          <p className="text-[0.8125rem] font-semibold text-paper">{t("This video couldn't play")}</p>
          <p className="text-xs text-fog">{t("Kick may have removed it, or the connection dropped.")}</p>
          <Button size="sm" className="mt-1" onClick={tryAgain}>
            {t("Try again")}
          </Button>
        </div>
      ) : (
        (retrying || (waiting && !paused)) && (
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

      {media && !failed && (
        <div
          data-player-controls
          className={cn(
            "@container/vod absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pt-14 pb-3 transition-opacity duration-150",
            showControls ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          {aboveSeek && <div className="mb-2.5 flex justify-end">{aboveSeek}</div>}
          <SeekBar media={media} src={src} storyboard={storyboard} mark={startAt === undefined ? start : 0} />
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
                    seekBy(media, step);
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
            <TimeLabel media={media} liveSince={liveSince} />
            {bigPicture && demoSong && songPlace === "controls" && (
              <div data-bp-skip className="ml-3 flex min-w-0 shrink [&>*]:max-w-full">
                <BigPictureSong slug="" compact />
              </div>
            )}
            <div className="flex-1" />
            {bigPicture && song && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} source={song} />}
            <SpeedMenu speed={speed} onChoose={setSpeed} onMenuOpenChange={setMenuOpen} />
            <QualityMenu qualities={qualities} playingLevel={playingLevel} onChoose={choose} onMenuOpenChange={setMenuOpen} />
            {onClip && (
              <button
                type="button"
                className={ICON_BUTTON}
                aria-label={t("Create clip")}
                title={t("Create clip")}
                onClick={() => {
                  media.pause();
                  onClip(media.currentTime, media.duration || 0);
                }}
              >
                <Clapperboard animateOnHover animateOnTap className="size-[18px]" />
              </button>
            )}
            {!bigPicture && song && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} source={song} />}
            {bigPicture && <PlayerHelp buttonClass={ICON_BUTTON} onMenuOpenChange={setMenuOpen} />}
            <VideoFitToggle />
            <TheaterToggle />
            {video && document.pictureInPictureEnabled && (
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

/** Re-renders on the player's own clock (timeupdate, ~4×/s), not a timer. */
function useMediaTime(media: MediaPlayer) {
  const [, rerender] = useState(0);
  useEffect(() => {
    const update = () => rerender((n) => n + 1);
    const events = ["timeupdate", "durationchange", "progress", "seeking"] as const;
    for (const e of events) media.addEventListener(e, update);
    return () => {
      for (const e of events) media.removeEventListener(e, update);
    };
  }, [media]);
  const duration = Number.isFinite(media.duration) ? media.duration : 0;
  const { buffered } = media;
  const bufferedEnd = buffered.length > 0 ? buffered.end(buffered.length - 1) : 0;
  return { current: media.currentTime, duration, bufferedEnd };
}

function TimeLabel({ media, liveSince }: { media: MediaPlayer; liveSince: number | null }) {
  const { current, duration } = useMediaTime(media);
  const moment = liveSince === null ? null : formatMoment(liveSince + current * 1000);
  return (
    <span className="ml-2 font-mono text-xs whitespace-nowrap text-paper/90 tabular">
      {formatDuration(current)} <span className="text-paper/50">/ {formatDuration(duration)}</span>
      {moment && (
        <span className="ml-3 @max-[640px]/vod:hidden" title={t("Live on {date} at {time}", moment)}>
          {moment.time}
        </span>
      )}
    </span>
  );
}

/** Click or drag to seek; hovering shows the time under the pointer. */
function SeekBar({
  media,
  src,
  storyboard,
  mark,
}: {
  media: MediaPlayer;
  src: string;
  storyboard: Storyboard | null;
  /** Seconds where the viewer stopped last time; 0 for none. */
  mark: number;
}) {
  const bigPicture = useUi((s) => s.bigPicture);
  const { current, duration, bufferedEnd } = useMediaTime(media);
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
    if (drag !== null && duration) media.currentTime = drag * duration;
    setDrag(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const seconds = seekSeconds(event, SEEK_STEP_S);
    const step = event.key === "ArrowRight" ? seconds : -seconds;
    seekBy(media, step);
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
