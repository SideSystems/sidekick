import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Gauge,
  Headphones,
  Lock,
  LockOpen,
  PictureInPicture2,
  Proportions,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Scan,
  Settings2,
  VolumeX,
} from "lucide-react";
import { AudioLines } from "@/components/animate-ui/icons/audio-lines";
import { Check } from "@/components/animate-ui/icons/check";
import { Clapperboard } from "@/components/animate-ui/icons/clapperboard";
import { Crop } from "@/components/animate-ui/icons/crop";
import { Maximize } from "@/components/animate-ui/icons/maximize";
import { MessageSquareText } from "@/components/animate-ui/icons/message-square-text";
import { Minimize } from "@/components/animate-ui/icons/minimize";
import { Pause } from "@/components/animate-ui/icons/pause";
import { Play } from "@/components/animate-ui/icons/play";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { Volume1 } from "@/components/animate-ui/icons/volume-1";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { updateSettings, useSettings } from "@/features/settings/settings";
import type { PlaybackEngine, Quality, QualityPreference } from "./playbackEngine";
import { formatDuration } from "@/lib/format";
import { useHotkeyHint } from "@/app/hotkeys";
import { openSettings, toggleTheater, useUi } from "@/app/ui";
import { LiveTimeline } from "./LiveTimeline";
import { BigPictureSong } from "@/features/bigpicture/BigPictureSong";
import { PlayerHelp } from "@/features/bigpicture/BigPictureHelp";
import type { SongSource } from "@/features/integrations/listen";
import { ShazamMenu } from "./ShazamMenu";
import { ambientSupported } from "./AmbientGlow";
import { steppedVolume } from "./volumeStep";
import { t } from "@/i18n";

/** Closer to the live edge than this counts as live. */
const AT_LIVE_S = 3;
/** Seconds stepped by the rewind / fast-forward buttons in live DVR mode (matches VodPlayer). */
const LIVE_SEEK_STEP_S = 10;

/** Turns the sound enhancer (steadier loudness, or the mix chosen in settings) on and off. */
export function AudioEnhancerToggle() {
  const on = useSettings((s) => s.audioOn);
  return (
    <button
      type="button"
      className={cn(ICON_BUTTON, on && "text-signal hover:text-signal")}
      aria-pressed={on}
      aria-label={t("Sound enhancer")}
      title={
        on
          ? t("Sound enhancer on\nClick to turn off\nRight-click to open its settings")
          : t("Sound enhancer off\nClick to turn on\nRight-click to open its settings")
      }
      onClick={() => updateSettings({ audioOn: !on })}
      onContextMenu={(e) => {
        e.preventDefault();
        openSettings("playback");
      }}
    >
      <AudioLines animateOnHover animateOnTap className="size-[18px]" />
    </button>
  );
}

export const ICON_BUTTON =
  "flex size-9 items-center justify-center rounded-lg text-paper/90 transition-colors duration-150 hover:bg-white/10 hover:text-paper";

export interface PlayerControlsProps {
  /** The `<video>` playing, for the browser's picture in picture; null when none does. */
  video: HTMLVideoElement | null;
  /** What song recognition listens to; its button shows only with one. */
  song: SongSource | null;
  engine: PlaybackEngine;
  qualities: readonly Quality[];
  playingLevel: number;
  paused: boolean;
  fullscreen: boolean;
  visible: boolean;
  onToggleFullscreen(): void;
  onMenuOpenChange(open: boolean): void;
  audioOnly: boolean;
  onToggleAudioOnly(): void;
  /** Chat over the video; the button shows in fullscreen only. */
  chatOverlay: boolean;
  onToggleChatOverlay(): void;
  /** Start of the ongoing broadcast's recording (ms); the rewind bar shows when known. */
  recordingStartedAt: number | null;
  /** Steps playback by `seconds` (negative = rewind); falls back to `engine.seekBy` when omitted. */
  onSeek?: (seconds: number) => void;
  /** Playback speed while rewound; the menu shows only then (at live there is nothing ahead to speed through). */
  rewindSpeed?: { value: number; onChoose(value: number): void };
  /** Opens the clip editor; the Clip button shows only when this is given (live and signed in). */
  onClip?: () => void;
  /** The channel, for the streamer's song that Big Picture can put among the buttons. */
  slug?: string;
  /** A volume of this player's own; without it the control is the app's. */
  volume?: OwnVolume;
  /** Locking this channel's volume, so changing it on another stream leaves this one be. */
  volumeLock?: VolumeLock;
  /** A quality choice of this player's own; without it the menu is the app's. */
  quality?: OwnQuality;
  /** Only the volume, the quality and fullscreen: for a player too small for the rest. */
  minimal?: boolean;
  /** Leaves out the ambient glow and theater mode, which a tile among others has no room or use for. */
  compact?: boolean;
  /** Replaces the browser's picture in picture (the multistream's stream windows). */
  onPip?: () => void;
}

/** On a narrow video the lesser buttons give way, so theatre mode and fullscreen are never cut off at the edge. */
const HIDE_NARROW = "contents @max-[580px]/controls:hidden";
const HIDE_NARROWEST = "contents @max-[480px]/controls:hidden";

export function PlayerControls(props: PlayerControlsProps) {
  const { video, song, engine, paused, fullscreen, visible, onToggleFullscreen, audioOnly, onToggleAudioOnly } = props;
  const pipSupported = document.pictureInPictureEnabled;
  const bigPicture = useUi((s) => s.bigPicture);
  const nowPlayingPlace = useSettings((s) => s.bigPictureNowPlaying);

  // A small player (a tile in a strip) has room for the volume, the quality and fullscreen, and nothing else.
  if (props.minimal) {
    return (
      <div
        data-player-controls
        className={cn(
          "absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2 pt-8 pb-1.5",
          "transition-opacity duration-150",
          visible ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <VolumeControl own={props.volume} />
        <div className="flex-1" />
        <QualityMenu
          own={props.quality}
          qualities={props.qualities}
          playingLevel={props.playingLevel}
          onChoose={(value) => {
            engine.setPreference(value);
            if (audioOnly) onToggleAudioOnly();
          }}
          onMenuOpenChange={props.onMenuOpenChange}
        />
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
          title={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? <Minimize className="size-[18px]" /> : <Maximize className="size-[18px]" />}
        </button>
      </div>
    );
  }

  return (
    <div
      data-player-controls
      className={cn(
        "@container/controls absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pt-14 pb-3",
        "transition-opacity duration-150",
        visible ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      {/* Big Picture keeps the bar and the time in place while the controls fade, so nothing jumps as they go. */}
      {(visible || bigPicture) && props.recordingStartedAt !== null && engine.canRewind && (
        <LiveTimeline engine={engine} startedAt={props.recordingStartedAt} />
      )}
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={() => (paused ? void engine.play().catch(() => undefined) : engine.pause())}
          aria-label={paused ? t("Play") : t("Pause")}
        >
          {paused ? (
            <Play animateOnHover animateOnTap className="size-[18px] fill-current" />
          ) : (
            <Pause animateOnHover animateOnTap className="size-[18px] fill-current" />
          )}
        </button>
        {props.recordingStartedAt !== null && engine.canRewind && <LiveSeekButtons engine={engine} onSeek={props.onSeek} />}
        <VolumeControl own={props.volume} lock={props.volumeLock} />
        <AudioEnhancerToggle />
        <LiveIndicator engine={engine} visible={visible || bigPicture} startedAt={props.recordingStartedAt} />
        {bigPicture && props.slug && nowPlayingPlace === "controls" && (
          <div data-bp-skip className="ml-3 flex min-w-0 shrink [&>*]:max-w-full">
            <BigPictureSong slug={props.slug} compact />
          </div>
        )}
        <div className="flex-1" />
        {bigPicture && song && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={props.onMenuOpenChange} source={song} />}
        {props.rewindSpeed && visible && (
          <RewindSpeedMenu engine={engine} speed={props.rewindSpeed} onMenuOpenChange={props.onMenuOpenChange} />
        )}
        <QualityMenu
          own={props.quality}
          qualities={props.qualities}
          playingLevel={props.playingLevel}
          onChoose={(value) => {
            engine.setPreference(value);
            if (audioOnly) onToggleAudioOnly();
          }}
          onMenuOpenChange={props.onMenuOpenChange}
        />
        <span className={HIDE_NARROWEST}>
          <button
            type="button"
            className={cn(ICON_BUTTON, audioOnly && "text-signal hover:text-signal")}
            aria-label={t("Audio only")}
            aria-pressed={audioOnly}
            title={audioOnly ? t("Audio only: on") : t("Audio only")}
            onClick={onToggleAudioOnly}
          >
            <Headphones className="size-[18px]" />
          </button>
        </span>
        {props.onClip && (
          <button type="button" className={ICON_BUTTON} aria-label={t("Create clip")} title={t("Create clip")} onClick={props.onClip}>
            <Clapperboard animateOnHover animateOnTap className="size-[18px]" />
          </button>
        )}
        <span className={HIDE_NARROWEST}>
          {!bigPicture && song && <ShazamMenu buttonClass={ICON_BUTTON} onMenuOpenChange={props.onMenuOpenChange} source={song} />}
        </span>
        {fullscreen && (
          <button
            type="button"
            className={cn(ICON_BUTTON, props.chatOverlay && "text-signal hover:text-signal")}
            aria-label={t("Chat over video")}
            aria-pressed={props.chatOverlay}
            title={t("Chat over video (Alt+C)")}
            onClick={props.onToggleChatOverlay}
          >
            <MessageSquareText animateOnHover animateOnTap className="size-[18px]" />
          </button>
        )}
        {bigPicture && <PlayerHelp buttonClass={ICON_BUTTON} onMenuOpenChange={props.onMenuOpenChange} />}
        <span className={HIDE_NARROW}>
          <VideoFitToggle />
        </span>
        {!props.compact && (
          <>
            <span className={HIDE_NARROW}>
              <AmbientToggle />
            </span>
            <TheaterToggle />
          </>
        )}
        <span className={HIDE_NARROWEST}>
          {((pipSupported && video) || props.onPip) && (
            <button
              type="button"
              className={ICON_BUTTON}
              aria-label={t("Picture in picture")}
              title={props.onPip ? t("Picture in picture: the stream in a window of its own") : t("Picture in picture")}
              onClick={
                props.onPip ??
                (() => {
                  if (!video) return;
                  void (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(
                    () => undefined,
                  );
                })
              }
            >
              <PictureInPicture2 className="size-[18px]" />
            </button>
          )}
        </span>
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
          title={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? (
            <Minimize animateOnHover animateOnTap className="size-[18px]" />
          ) : (
            <Maximize animateOnHover animateOnTap className="size-[18px]" />
          )}
        </button>
      </div>
    </div>
  );
}

const VIDEO_FITS = ["fit", "zoom", "fill"] as const;
const VIDEO_FIT_LABEL = { fit: "Fit", zoom: "Zoom", fill: "Fill" } as const;
const VIDEO_FIT_ICON = { fit: Scan, zoom: Crop, fill: Proportions } as const;
export const VIDEO_FIT_CLASS = { fit: "object-contain", zoom: "object-cover", fill: "object-fill" } as const;

/** The class that sets how a `<video>` fills its area, per the "Video size" setting. */
export function useVideoFitClass(): string {
  return VIDEO_FIT_CLASS[useSettings((s) => s.videoFit)];
}

/** Cycles fit → zoom (crops the edges to cover) → fill (stretches to the area). */
export function VideoFitToggle() {
  const fit = useSettings((s) => s.videoFit);
  const Icon = VIDEO_FIT_ICON[fit];
  const next = VIDEO_FITS[(VIDEO_FITS.indexOf(fit) + 1) % VIDEO_FITS.length] ?? "fit";
  return (
    <button
      type="button"
      className={cn(ICON_BUTTON, fit !== "fit" && "text-signal hover:text-signal")}
      aria-label={t("Video size: {v1}", { v1: VIDEO_FIT_LABEL[fit] })}
      title={t("Video size: {v1} (click for {v2})", { v1: VIDEO_FIT_LABEL[fit], v2: VIDEO_FIT_LABEL[next] })}
      onClick={() => updateSettings({ videoFit: next })}
    >
      <Icon className="size-[18px]" />
    </button>
  );
}

function AmbientToggle() {
  const ambient = useSettings((s) => s.ambient);
  if (!ambientSupported()) return null;
  return (
    <button
      type="button"
      className={cn(ICON_BUTTON, ambient && "text-signal hover:text-signal")}
      aria-label={t("Ambient glow")}
      aria-pressed={ambient}
      title={ambient ? t("Ambient glow: on") : t("Ambient glow: off")}
      onClick={() => updateSettings({ ambient: !ambient })}
    >
      <Sparkles animateOnHover animateOnTap className="size-[18px]" />
    </button>
  );
}

export function TheaterToggle() {
  const theater = useUi((s) => s.theater);
  const bigPicture = useUi((s) => s.bigPicture);
  const hint = useHotkeyHint("theater");
  // Big Picture is always in the theatre, and the channel has its own button in the top bar (and the I key): none here.
  if (bigPicture) return null;
  return (
    <button
      type="button"
      className={cn(ICON_BUTTON, theater && "text-signal hover:text-signal")}
      aria-label={t("Theatre mode")}
      aria-pressed={theater}
      title={t("Theatre mode") + hint}
      onClick={toggleTheater}
    >
      <RectangleHorizontal className="size-[18px]" />
    </button>
  );
}

export const WHEEL_STEP_DELTA = 40;

/** A player with a volume of its own (the multistream's), instead of the app's. */
export interface OwnVolume {
  volume: number;
  muted: boolean;
  set(volume: number, muted: boolean): void;
}

export interface VolumeLock {
  locked: boolean;
  toggle(): void;
}

export function VolumeControl({ own, lock }: { own?: OwnVolume; lock?: VolumeLock }) {
  const settingsVolume = useSettings((s) => s.volume);
  const settingsMuted = useSettings((s) => s.muted);
  const volume = own ? own.volume : settingsVolume;
  const muted = own ? own.muted : settingsMuted;
  const set = (nextVolume: number, nextMuted: boolean) =>
    own ? own.set(nextVolume, nextMuted) : updateSettings({ volume: nextVolume, muted: nextMuted });
  // The wheel listener is set up once and must read the latest state.
  const latest = useRef({ volume, muted, set });
  latest.current = { volume, muted, set };
  const effective = muted ? 0 : volume;
  const Icon = effective === 0 ? VolumeX : effective < 0.5 ? Volume1 : Volume2;

  // The wheel over the volume control steps it. A native listener: React's wheel handlers are passive and could not stop the page from scrolling.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let pending = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // A mouse wheel notch is ~100; a touchpad sends many small deltas, so they add up to a step.
      pending += event.deltaY;
      if (Math.abs(pending) < WHEEL_STEP_DELTA) return;
      const direction = pending < 0 ? 1 : -1;
      pending = 0;
      const current = latest.current;
      const next = steppedVolume(current.muted ? 0 : current.volume, direction);
      current.set(next, next === 0);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  return (
    // The wheel sets the volume here, so the page must not scroll under it.
    <div ref={root} data-lenis-prevent-wheel className="group/volume flex items-center">
      <button
        type="button"
        className={ICON_BUTTON}
        aria-label={muted ? t("Unmute") : t("Mute")}
        onClick={() => set(!muted || volume > 0 ? volume : 0.5, !muted)}
      >
        <Icon className="size-[18px]" />
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={effective}
        aria-label={t("Volume")}
        onKeyDown={(e) => {
          // Arrows step by 5 %, like the keys over the video, instead of the slider's own 1 %.
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          // Big Picture: Up and Down move to the next row of the player; only Left and Right change the volume.
          if (useUi.getState().bigPicture && (e.key === "ArrowUp" || e.key === "ArrowDown")) return;
          e.preventDefault();
          const next = steppedVolume(effective, e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : -1);
          set(next, next === 0);
        }}
        onChange={(e) => set(Number(e.target.value), Number(e.target.value) === 0)}
        className="h-1 w-0 accent-paper opacity-0 transition-[width,opacity] duration-150 group-has-[:focus-visible]/volume:w-20 group-has-[:focus-visible]/volume:opacity-100 group-hover/volume:w-20 group-hover/volume:opacity-100"
      />
      <span className="ml-1.5 w-9 text-xs text-mist tabular-nums select-none" aria-hidden>
        {Math.round(effective * 100)}%
      </span>
      {lock && (
        <button
          type="button"
          aria-pressed={lock.locked}
          aria-label={t("Lock volume for this channel")}
          title={lock.locked ? t("Volume locked for this channel: changing it elsewhere leaves it be") : t("Lock volume for this channel")}
          onClick={lock.toggle}
          className={cn(
            "flex h-7 shrink-0 items-center justify-center overflow-hidden rounded-md transition-[width,opacity,color] duration-150 hover:bg-white/10",
            lock.locked
              ? "w-7 text-signal"
              : // Unlocked, it takes no room until the volume is hovered or focused, like the slider.
                "w-0 text-paper/70 opacity-0 group-has-[:focus-visible]/volume:w-7 group-has-[:focus-visible]/volume:opacity-100 group-hover/volume:w-7 group-hover/volume:opacity-100 hover:text-paper",
          )}
        >
          {lock.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
        </button>
      )}
    </div>
  );
}

function LiveIndicator({ engine, visible, startedAt }: { engine: PlaybackEngine; visible: boolean; startedAt: number | null }) {
  return visible ? <LiveIndicatorTicking engine={engine} startedAt={startedAt} /> : null;
}

/** −10 s / +10 s seek buttons for live DVR rewind (matches VodPlayer). Forward is disabled when already at live. */
function LiveSeekButtons({ engine, onSeek }: { engine: PlaybackEngine; onSeek?: (seconds: number) => void }) {
  const [timeshifted, setTimeshifted] = useState(() => engine.timeshifted);
  useEffect(() => {
    setTimeshifted(engine.timeshifted);
    return engine.on("time", () => setTimeshifted(engine.timeshifted));
  }, [engine]);

  return (
    <>
      {([-LIVE_SEEK_STEP_S, LIVE_SEEK_STEP_S] as const).map((step) => {
        const forward = step > 0;
        const disabled = forward && !timeshifted;
        const label = forward ? t("Forward {count} s", { count: LIVE_SEEK_STEP_S }) : t("Back {count} s", { count: LIVE_SEEK_STEP_S });
        const Icon = forward ? RotateCw : RotateCcw;
        return (
          <button
            key={step}
            type="button"
            disabled={disabled}
            className={cn(ICON_BUTTON, "relative disabled:pointer-events-none disabled:opacity-35")}
            aria-label={label}
            title={label}
            onClick={() => {
              if (disabled) return;
              if (onSeek) onSeek(step);
              else engine.seekBy(step);
            }}
          >
            <Icon className="size-[22px]" strokeWidth={1.75} />
            <span
              aria-hidden
              className="absolute translate-y-px text-[0.4375rem] leading-none font-bold [text-box:trim-both_cap_alphabetic]"
            >
              {LIVE_SEEK_STEP_S}
            </span>
          </button>
        );
      })}
    </>
  );
}

/**
 * Only ticks while controls are visible. At live: LIVE and the stream's
 * length; rewound: where playback is out of how long the stream is, and a
 * way back. "Behind" counts from the newest frame Kick has published, not
 * from the broadcaster: Kick's own pipeline delay can't be caught up.
 */
function LiveIndicatorTicking({ engine, startedAt }: { engine: PlaybackEngine; startedAt: number | null }) {
  useNow();
  const behind = engine.behind;
  const atLive = !engine.timeshifted || behind === null || behind < AT_LIVE_S;
  const edge = engine.liveEdge;
  const total = startedAt !== null ? formatDuration((edge - startedAt) / 1000) : null;

  if (atLive) {
    return (
      <span className="ml-2 inline-flex items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold tracking-wide text-signal">
          <span className="size-1.5 rounded-full bg-signal" />
          {t("LIVE")}
        </span>
        {total && <span className="font-mono text-paper/60 tabular">{total}</span>}
      </span>
    );
  }
  const position = Math.min(edge, engine.displayPosition);
  return (
    <span className="ml-2 inline-flex items-center gap-2 text-xs">
      <span className="font-mono text-paper/90 tabular">
        {startedAt !== null ? (
          <>
            {formatDuration((position - startedAt) / 1000)} <span className="text-paper/50">/ {total}</span>
          </>
        ) : (
          `−${formatDuration(behind)}`
        )}
      </span>
      <button
        type="button"
        onClick={() => engine.goLive()}
        className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-semibold tracking-wide text-mist hover:bg-white/10 hover:text-paper"
        title={t("{v1} behind live. Jump to live", { v1: formatDuration(behind) })}
      >
        <span className="size-1.5 rounded-full bg-fog" />
        {t("LIVE")}
      </button>
    </span>
  );
}

/** A quality choice of this player's own (the multistream's), instead of the app's. */
export interface OwnQuality {
  preference: QualityPreference;
  set(value: QualityPreference): void;
}

export interface QualityMenuProps {
  qualities: readonly Quality[];
  /** Without it the menu shows and saves the app's quality. */
  own?: OwnQuality;
  playingLevel: number;
  /** Applies the choice to the player; the menu also saves it as the preference. */
  onChoose(value: QualityPreference): void;
  onMenuOpenChange(open: boolean): void;
}

export function QualityMenu({ qualities, playingLevel, onChoose, onMenuOpenChange, own }: QualityMenuProps) {
  const settingsQuality = useSettings((s) => s.quality);
  const preference = own ? own.preference : settingsQuality;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onMenuOpenChange(open);
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onMenuOpenChange]);

  if (qualities.length === 0) return null;
  const playing = qualities.find((q) => q.level === playingLevel);
  // The label follows the choice at once; the old quality plays out its buffered frames meanwhile.
  const chosen = preference === "auto" ? playing : (qualities.find((q) => q.height <= preference) ?? playing);
  const choose = (value: "auto" | number) => {
    if (own) own.set(value);
    else updateSettings({ quality: value });
    onChoose(value);
    setOpen(false);
  };
  const isSelected = (value: "auto" | number) =>
    value === "auto" ? preference === "auto" : preference !== "auto" && qualities.find((q) => q.height <= preference)?.height === value;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-paper/90 hover:bg-white/10 hover:text-paper"
      >
        <Settings2 className="size-4" />
        <span className="tabular">{t(chosen?.label) ?? t("Auto")}</span>
        {/* What actually plays, when it isn't the choice: a switch under way, or a fallback after a lag. */}
        {playing && chosen && playing.level !== chosen.level ? <span className="tabular text-fog">· {t(playing.label)}</span> : null}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t("Quality")}
          data-player-popout
          className="absolute right-0 bottom-11 min-w-44 rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
        >
          <QualityItem selected={isSelected("auto")} onSelect={() => choose("auto")}>
            {t("Auto")}
            {preference === "auto" && playing ? <span className="text-fog"> · {t(playing.label)}</span> : null}
          </QualityItem>
          {qualities.map((q) => (
            <QualityItem key={q.level} selected={isSelected(q.height)} onSelect={() => choose(q.height)}>
              {t(q.label)}
            </QualityItem>
          ))}
        </div>
      )}
    </div>
  );
}

/** The speed menu of a rewound live stream; ticks so it appears and goes with the rewind, but never vanishes while open. */
function RewindSpeedMenu({
  engine,
  speed,
  onMenuOpenChange,
}: {
  engine: PlaybackEngine;
  speed: { value: number; onChoose(value: number): void };
  onMenuOpenChange(open: boolean): void;
}) {
  useNow();
  const [open, setOpen] = useState(false);
  const onOpenChange = useCallback(
    (value: boolean) => {
      setOpen(value);
      onMenuOpenChange(value);
    },
    [onMenuOpenChange],
  );
  if (!engine.timeshifted && !open) return null;
  return <SpeedMenu speed={speed.value} onChoose={speed.onChoose} onMenuOpenChange={onOpenChange} />;
}

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4] as const;

/** Playback speed of a recording or clip. The chat replay follows the video's clock, so it speeds up with it. */
export function SpeedMenu({
  speed,
  onChoose,
  onMenuOpenChange,
}: {
  speed: number;
  onChoose(value: number): void;
  onMenuOpenChange(open: boolean): void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onMenuOpenChange(open);
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onMenuOpenChange]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Playback speed")}
        title={t("Playback speed")}
        className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-paper/90 hover:bg-white/10 hover:text-paper"
      >
        <Gauge className="size-4" />
        <span className="tabular">{speed}×</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t("Playback speed")}
          data-player-popout
          className="absolute right-0 bottom-11 min-w-32 rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
        >
          {SPEEDS.map((s) => (
            <QualityItem
              key={s}
              selected={s === speed}
              onSelect={() => {
                onChoose(s);
                setOpen(false);
              }}
            >
              {s === 1 ? t("Normal") : `${s}×`}
            </QualityItem>
          ))}
        </div>
      )}
    </div>
  );
}

function QualityItem({ selected, onSelect, children }: { selected: boolean; onSelect(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onSelect}
      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-mist hover:bg-hover hover:text-paper aria-checked:text-paper [[data-bp]_&]:gap-3 [[data-bp]_&]:rounded-2xl [[data-bp]_&]:px-4 [[data-bp]_&]:py-3 [[data-bp]_&]:text-xl"
    >
      <Check animateOnHover animateOnTap className={cn("size-3.5 text-signal", selected ? "opacity-100" : "opacity-0")} />
      <span className="tabular">{children}</span>
    </button>
  );
}
