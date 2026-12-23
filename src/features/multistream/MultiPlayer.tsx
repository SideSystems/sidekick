import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ViewerCount } from "@/components/LiveSignal";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { twitchAdHandler, usePlaybackSource } from "@/features/player/playbackSource";
import { parseChannelKey } from "@/lib/channelKey";
import { useLiveRecording } from "@/features/channel/channelMediaQueries";
import { useSettled } from "@/hooks/useSettled";
import { useKickSession } from "@/features/auth/kickSession";
import { useSettings } from "@/features/settings/settings";
import { liveClipSource, openClipCreator } from "@/features/clips/clipEditorStore";
import { HlsEngine, type Quality, type QualityPreference } from "@/features/player/hlsEngine";
import type { PlaybackEngine } from "@/features/player/playbackEngine";
import { adoptPlayer, destroySoon, keepEngine, markTilePlaying } from "@/features/player/playerHandoff";
import { useAudioEnhancer } from "@/features/player/audioEnhancer";
import { bufferAhead, LatencyReducer, shouldChaseLatency } from "@/features/player/latencyReducer";
import { reducerModeFor } from "@/features/player/engineChoice";
import { PlayheadWatchdog } from "@/features/player/playheadWatchdog";
import { reducerSettings, StreamFlow } from "@/features/player/streamFlow";
import { reportWatching } from "./multiWatch";
import { enterVideoFullscreen, exitVideoFullscreen } from "@/features/player/fullscreen";
import { PlayerControls, useVideoFitClass } from "@/features/player/PlayerControls";
import { t } from "@/i18n";
import { useWatchActivity } from "@/features/wrapped/useWatchActivity";

const RELOAD_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];
const CONTROLS_IDLE_MS = 2_500;
/** Below this width a tile has room for the short controls only. */
const NARROW_PX = 560;
const SMALL_QUALITY = 360;
const LATENCY_SAMPLE_MS = 250;
/** How often the badge's numbers change on screen. */
const LATENCY_SHOWN_EVERY_MS = 1_000;
/** Share of each new reading that goes into the shown value (four readings a second: a time constant of about four seconds). */
const DISPLAY_SMOOTHING = 0.06;
/** A "waiting" with less than this buffered means the network fell behind (not a decoder hiccup). */
const RAN_DRY_S = 0.5;

/**
 * One stream of the multistream: the normal player's engine and controls (play, volume, enhancer, quality, audio only, clip, picture in
 * picture, fullscreen, rewind). The volume, mute and quality are this player's own, kept by the multistream and not the app's.
 */
export function MultiPlayer({
  slug,
  viewers,
  sound,
  onSound,
  quality,
  onQuality,
  small,
  onPip,
  badgeOnHover = false,
  compact = true,
}: {
  slug: string;
  /** Shown in fullscreen, where the tile's own label with the count is not. */
  viewers?: number;
  sound: { volume: number; muted: boolean };
  onSound(volume: number, muted: boolean): void;
  quality: QualityPreference;
  onQuality(value: QualityPreference): void;
  /** A tile in the strip beside the focus: it plays at 360p to spare the network, whatever `quality` is for when it is big. */
  small: boolean;
  /** Puts the stream into a window of its own instead of the browser's picture in picture, so several can be out at once. */
  onPip?: () => void;
  /** The latency badge shows with the controls only (a stream window, where the picture is all there is). */
  badgeOnHover?: boolean;
  /** A tile among others (the default); false on a channel page of its own, with theatre mode and the ambient light toggle. */
  compact?: boolean;
}) {
  // `slug` is a channel key: Twitch streams play the same way, without Kick's rewind, clips and watch reporting.
  const channel = usePlaybackSource(slug);
  const { platform, slug: name } = parseChannelKey(slug);
  const isKick = platform === "kick";
  const lowLatency = useSettings((s) => s.lowLatency);
  const audioQuality = useSettings((s) => s.audioModeQuality);
  const showLatency = useSettings((s) => s.showLatency);
  const session = useKickSession((s) => s.status);
  const fitClass = useVideoFitClass();
  const recording = useLiveRecording(name, useSettled(name, 5_000) && isKick && channel.data?.live === true);

  const containerRef = useRef<HTMLDivElement>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  // The stream that was playing on the channel page goes on here, its video and engine taken over (see playerHandoff), instead of
  // loading again. The tile's own <video> then stays empty and hidden.
  const [adopted] = useState(() => adoptPlayer(slug));
  const ownVideoRef = useRef<HTMLVideoElement | null>(null);
  const ownVideo = useCallback(
    (element: HTMLVideoElement | null) => {
      ownVideoRef.current = element;
      if (!adopted) setVideo(element);
    },
    [adopted],
  );
  useLayoutEffect(() => {
    if (!adopted) return;
    if (adopted.video.nextSibling !== ownVideoRef.current) ownVideoRef.current?.before(adopted.video);
    setVideo(adopted.video);
  }, [adopted]);
  const [engine, setEngine] = useState<PlaybackEngine | null>(null);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [ad, setAd] = useState(false);
  // A narrow tile, such as one in the strip beside the focus, gets the short set of controls.
  const [narrow, setNarrow] = useState(false);
  /** What the badge shows, read once a second: the buffered latency (as the normal player's badge and the Enhancer extension show it) and the delay behind the streamer. */
  const [latency, setLatency] = useState<{
    buffer: number;
    endToEnd: number | null;
    rate: number;
    margin: number;
    goodUpTo: number;
    chasing: boolean;
  } | null>(null);
  const loadedRef = useRef(false);
  const attemptRef = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refetchRef = useRef(channel.refetch);
  refetchRef.current = channel.refetch;
  // In the strip a choice from the menu holds until the tile is big again or goes back into the strip.
  const [smallChoice, setSmallChoice] = useState<QualityPreference>(SMALL_QUALITY);
  const wanted = small ? smallChoice : quality;
  const qualityRef = useRef(wanted);
  qualityRef.current = wanted;

  const start = useCallback((target: HTMLVideoElement) => {
    target.play().catch(() => {
      // Sound was refused (no click yet): carry on without it rather than not at all.
      target.muted = true;
      void target.play().catch(() => undefined);
    });
  }, []);

  useEffect(() => {
    if (!video) return;
    let disposed = false;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    const reload = () => {
      if (disposed) return;
      loadedRef.current = false;
      setReconnecting(true);
      const delay = RELOAD_BACKOFF_MS[Math.min(attemptRef.current, RELOAD_BACKOFF_MS.length - 1)] ?? 30_000;
      attemptRef.current += 1;
      reloadTimer = setTimeout(async () => {
        const result = await refetchRef.current();
        if (disposed || loadedRef.current) return;
        const url = result.data?.live ? result.data.playbackUrl : null;
        if (url) {
          loadedRef.current = true;
          created.load(url);
        } else if (result.data?.live === false) setReconnecting(false);
        else reload();
      }, delay);
    };
    const handlers = {
      onQualities: (list: Quality[]) => {
        setQualities(list);
        start(video);
      },
      onLevelPlaying: setPlayingLevel,
      onNeedsNewSource: reload,
      onAd: isKick
        ? undefined
        : twitchAdHandler(
            name,
            setAd,
            (url) => created.load(url),
            () => !disposed,
          ),
    };
    const reuse = adopted && adopted.video === video && adopted.engine.isLowLatency === (lowLatency && isKick) ? adopted.engine : null;
    const created = reuse ?? new HlsEngine(video, handlers, { preference: qualityRef.current, lowLatency: lowLatency && isKick });
    if (reuse) {
      keepEngine(reuse);
      reuse.rebind(handlers);
      reuse.setPreference(qualityRef.current);
      // Already playing its stream: nothing to load.
      loadedRef.current = true;
      start(video);
    }
    setEngine(created);
    return () => {
      disposed = true;
      clearTimeout(reloadTimer);
      if (created === adopted?.engine) destroySoon(created);
      else created.destroy();
      loadedRef.current = false;
      setEngine(null);
      setQualities([]);
      setAd(false);
    };
  }, [video, lowLatency, start, isKick, adopted, name]);

  useEffect(() => {
    engine?.setAudioOnly(audioOnly, audioQuality);
  }, [engine, audioOnly, audioQuality]);

  const recordingUrl = recording.data?.sourceUrl ?? null;
  useEffect(() => {
    engine?.setRecording(recordingUrl);
  }, [engine, recordingUrl]);

  const playbackUrl = channel.data?.live ? channel.data.playbackUrl : null;
  useEffect(() => {
    if (!engine || !playbackUrl || loadedRef.current) return;
    loadedRef.current = true;
    engine.load(playbackUrl);
  }, [engine, playbackUrl]);

  // Moving into the strip goes down to 360p; moving out goes back to the stream's own choice.
  const wasSmall = useRef(small);
  useEffect(() => {
    if (wasSmall.current === small) return;
    wasSmall.current = small;
    if (small) setSmallChoice(SMALL_QUALITY);
    engine?.setPreference(small ? SMALL_QUALITY : quality);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [small, engine]);

  // As in the normal player: four times a second the buffer is measured and playback steered toward the live edge (the latency
  // reducer), and a stuck playhead is nudged on.
  useEffect(() => {
    if (!engine || !video) return;
    const mode = reducerModeFor(engine.kind);
    const displayResetJump = mode === "seekOnly" ? 5 : 2;
    const reducer = new LatencyReducer(mode);
    const flow = new StreamFlow(slug);
    const watchdog = new PlayheadWatchdog();
    let started = false;
    let shownAt = 0;
    let shown: number | undefined;
    const onPlaying = () => {
      started = true;
    };
    const onWaiting = () => {
      if (started && !video.seeking && (bufferAhead(video) ?? 0) < RAN_DRY_S) reducer.onStall(performance.now());
    };
    video.addEventListener("playing", onPlaying);
    video.addEventListener("waiting", onWaiting);
    const timer = setInterval(() => {
      const settings = useSettings.getState();
      const ahead = bufferAhead(video);
      const playing = !video.paused && !video.seeking;
      const now = performance.now();
      const nudge = watchdog.tick({ readyState: video.readyState, ahead, playing, now });
      if (nudge > 0) {
        video.currentTime += nudge;
        return;
      }
      // The startup trim moved the playhead: `ahead` above predates the seek, so end this tick.
      if (engine.sample()) return;
      const steer = !engine.timeshifted;
      flow.measure(now, steer && !video.paused && ahead !== undefined ? video.currentTime + ahead : undefined);
      const limits = reducerSettings(settings, flow);
      const out = reducer.tick({ ahead, playing: playing && steer, now, segmentDuration: engine.segmentDuration }, limits);
      // Twitch stays at 1×; Kick chases continuously on Windows and on Linux by rare skips only, rate stays 1× (as in NativePlayer).
      const chase = shouldChaseLatency(settings.latencyReducer, isKick);
      const rate = chase ? out.rate : 1;
      if (chase && out.skip > 0) video.currentTime += out.skip;
      if (video.playbackRate !== rate) video.playbackRate = rate;
      if (out.latency !== undefined) {
        // The buffer rises and falls with each arriving segment; the badge shows its average over a few seconds, so it reads calmly.
        shown =
          shown === undefined || Math.abs(out.latency - shown) > displayResetJump
            ? out.latency
            : shown + (out.latency - shown) * DISPLAY_SMOOTHING;
        if (now - shownAt >= LATENCY_SHOWN_EVERY_MS) {
          shownAt = now;
          if (showLatencyBadgeRef.current) {
            setLatency({
              buffer: shown,
              endToEnd: engine.latency,
              rate,
              margin: limits.automatic ? 0 : reducer.safetyMargin,
              goodUpTo: limits.maxThreshold,
              chasing: chase,
            });
          }
        }
      }
    }, LATENCY_SAMPLE_MS);
    return () => {
      clearInterval(timer);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("waiting", onWaiting);
      video.playbackRate = 1;
    };
  }, [engine, video, isKick, slug]);

  useAudioEnhancer(video);

  const ducked = usePlaybackStats((s) => s.ducked || s.silenced);
  const level = sound.muted || ducked ? 0 : sound.volume;
  useEffect(() => {
    if (!video) return;
    video.volume = Math.min(1, level);
    video.muted = level <= 0;
  }, [video, level]);

  useEffect(() => {
    if (!video) return;
    const onPlaying = () => {
      setPaused(false);
      setBuffering(false);
      setReconnecting(false);
      attemptRef.current = 0;
      // The channel page's native player plays on until this tile plays (see playerHandoff).
      markTilePlaying(slug);
    };
    const onPause = () => setPaused(true);
    const onWaiting = () => setBuffering(true);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    // A taken-over video is playing already: its "playing" came before anyone here listened.
    if (!video.paused && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) onPlaying();
    return () => {
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
    };
  }, [video, slug]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => setNarrow(document.fullscreenElement !== container && container.clientWidth < NARROW_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      clearTimeout(idleTimer.current);
    };
  }, []);

  // Leaving fullscreen with Esc ends the element's fullscreen only; take the window out of it too.
  const wasFullscreen = useRef(false);
  useEffect(() => {
    if (wasFullscreen.current && !fullscreen) void exitVideoFullscreen();
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);

  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (container) void (fullscreen ? exitVideoFullscreen() : enterVideoFullscreen(container));
  };

  const revealControls = () => {
    setControlsVisible(true);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_IDLE_MS);
  };

  const offline = channel.data?.live === false;
  // A live stream that plays counts as watched on Kick, like the normal player's.
  const watching = isKick && channel.data?.live === true && !paused;
  useWatchActivity(slug, channel.data?.live === true && !paused);
  useEffect(() => {
    reportWatching(slug, watching);
    return () => reportWatching(slug, false);
  }, [slug, watching]);
  const showControls = controlsVisible || paused || menuOpen;
  const showLatencyBadgeRef = useRef(false);
  showLatencyBadgeRef.current = showLatency && (!badgeOnHover || showControls);

  // The taken-over video is not React's: it gets the look and the double click of the tile's own here.
  const toggleFullscreenRef = useRef(toggleFullscreen);
  toggleFullscreenRef.current = toggleFullscreen;
  useLayoutEffect(() => {
    if (!adopted) return;
    adopted.video.className = cn("size-full", fitClass, (offline || audioOnly) && "invisible");
    adopted.video.playsInline = true;
    const onDoubleClick = () => toggleFullscreenRef.current();
    adopted.video.addEventListener("dblclick", onDoubleClick);
    return () => adopted.video.removeEventListener("dblclick", onDoubleClick);
  }, [adopted, fitClass, offline, audioOnly]);

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControls}
      onMouseLeave={() => setControlsVisible(false)}
      className={cn("absolute inset-0 overflow-hidden bg-black", !showControls && !offline && "cursor-none")}
    >
      <video
        ref={ownVideo}
        playsInline
        onDoubleClick={toggleFullscreen}
        className={cn("size-full", fitClass, (offline || audioOnly) && "invisible", adopted && "hidden")}
      />
      {audioOnly && !offline && (
        <div className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-mist">{t("Audio only")}</div>
      )}
      {offline ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
          <p className="text-[0.8125rem] font-semibold text-paper">
            {name} {t("is offline")}
          </p>
          <p className="text-xs text-fog">{t("Playback starts here when the stream goes live.")}</p>
        </div>
      ) : (
        (buffering || reconnecting) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
            <span className="size-7 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
            {reconnecting && <span className="text-xs text-mist">{t("Reconnecting…")}</span>}
          </div>
        )
      )}
      {fullscreen && viewers !== undefined && !offline && (
        <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-2 py-0.5">
          <ViewerCount viewers={viewers} className="font-medium text-paper" />
        </span>
      )}
      {ad && !offline && (
        <span className="pointer-events-none absolute top-2 right-2 rounded-md bg-amber px-1.5 py-0.5 text-2xs font-semibold text-black">
          {t("Ad")}
        </span>
      )}
      {latency !== null && !offline && showLatency && isKick && (!badgeOnHover || showControls) && (
        <button
          type="button"
          onClick={() => engine?.goLive()}
          title={[
            t("Seconds of video buffered ahead of what you see (same as the Enhancer extension)."),
            latency.endToEnd !== null ? t("About {v1}s behind the broadcaster.", { v1: latency.endToEnd.toFixed(1) }) : null,
            latency.margin > 0
              ? t("+{v1}s safety margin after the picture stalled: the network could not keep up.", { v1: latency.margin.toFixed(1) })
              : null,
            t("Click to jump to live."),
          ]
            .filter(Boolean)
            .join("\n")}
          className="absolute top-9 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-2xs text-mist hover:bg-black/75 hover:text-paper"
        >
          <span className={cn("size-1.5 rounded-full", latency.buffer <= Math.max(latency.goodUpTo, 1) ? "bg-ok" : "bg-amber")} />
          <span className="font-mono tabular text-paper">{latency.buffer.toFixed(1)}s</span>
          {Math.abs(latency.rate - 1) >= 0.005 && <span className="font-mono tabular text-fog">{latency.rate.toFixed(2)}×</span>}
        </button>
      )}
      {video && engine && !offline && (
        <PlayerControls
          video={video}
          engine={engine}
          qualities={qualities}
          playingLevel={playingLevel}
          paused={paused}
          fullscreen={fullscreen}
          visible={showControls}
          audioOnly={audioOnly}
          onToggleAudioOnly={() => setAudioOnly(!audioOnly)}
          chatOverlay={false}
          onToggleChatOverlay={() => undefined}
          onToggleFullscreen={toggleFullscreen}
          onMenuOpenChange={setMenuOpen}
          recordingStartedAt={recording.data?.startedAt ?? null}
          slug={isKick ? slug : undefined}
          volume={{ volume: sound.volume, muted: sound.muted, set: onSound }}
          quality={{ preference: wanted, set: small ? setSmallChoice : onQuality }}
          compact={compact}
          minimal={narrow}
          onPip={onPip}
          onClip={
            isKick && session === "connected" && channel.data?.live === true
              ? () => openClipCreator(slug, liveClipSource(engine, recording.data?.startedAt ?? null))
              : undefined
          }
        />
      )}
    </div>
  );
}
