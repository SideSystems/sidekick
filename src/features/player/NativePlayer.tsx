import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isKickKey, parseChannelKey } from "@/lib/channelKey";
import { twitchAdHandler, usePlaybackSource } from "./playbackSource";
import { Headphones } from "lucide-react";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { cn } from "@/lib/cn";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { FullscreenChat } from "@/features/chat/FullscreenChat";
import { setChannelSound, toggleChannelVolumeLock, updateSettings, useChannelSound, useSettings } from "@/features/settings/settings";
import { HlsEngine } from "./hlsEngine";
import { MpvEngine } from "./mpvEngine";
import { setPlaying } from "./panelSound";
import { useVideoHole } from "./videoHole";
import {
  chooseEngine,
  engineKnownNow,
  markNativePlayerFailed,
  nativePlayerAvailable,
  reducerModeFor,
  type EngineKind,
} from "./engineChoice";
import { platform } from "@/lib/platform";
import type { EngineHandlers, PlaybackEngine, Quality } from "./playbackEngine";
import { holdUntilTilePlays, parkPlayer, registerNativePlayer, releaseHeldPlayer } from "./playerHandoff";
import { enterVideoFullscreen, exitVideoFullscreen } from "./fullscreen";
import { bigPictureActive } from "@/features/bigpicture/bigPicture";
import { playerVerticalNav, seekSeconds } from "@/features/bigpicture/playerNav";
import { BigPictureOverlay } from "@/features/bigpicture/BigPictureOverlay";
import { hotkeyPressed } from "@/app/hotkeys";
import { useUi } from "@/app/ui";
import { PlayerControls, useVideoFitClass } from "./PlayerControls";
import { LatencyReducer, ranDry, shouldChaseLatency } from "./latencyReducer";
import { PlayheadWatchdog } from "./playheadWatchdog";
import { reducerSettings, StreamFlow } from "./streamFlow";
import {
  publishClock,
  publishFlow,
  publishJumpToLive,
  publishResetStability,
  publishRewind,
  publishSample,
  publishVideo,
  takeRewindRequest,
  usePlaybackStats,
} from "./playbackStats";
import { engineClock, videoClock } from "./replayClock";
import { call } from "@/lib/ipc";
import { useKickSession } from "@/features/auth/kickSession";
import { useLiveRecording } from "@/features/channel/channelMediaQueries";
import { useSettled } from "@/hooks/useSettled";
import { PlayerOsd, type OsdEvent } from "./PlayerOsd";
import { steppedVolume } from "./volumeStep";
import { setMediaSound, useAudioEnhancer, useNativeAudioEnhancer } from "./audioEnhancer";
import { liveClipSource, openClipCreator } from "@/features/clips/clipEditorStore";
import { t } from "@/i18n";
import { useWatchActivity } from "@/features/wrapped/useWatchActivity";

const CONTROLS_IDLE_MS = 2_500;
const SEEK_STEP_S = 10;
const RELOAD_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];
/** After returning from a hidden window, jump to live if this far behind. */
const RESYNC_AFTER_HIDDEN_S = 15;
const LATENCY_SAMPLE_MS = 250;
/** Rewound further than this behind live, the chat shows what was said at the picture's moment instead of live chat. */
const REWIND_CHAT_S = 5;
/** The recording lags live by about 10–30 s; a sped-up rewind that runs out of it closer than this goes live. */
const CATCH_UP_LIVE_S = 90;

/**
 * Own player: hls.js on the stream's HLS ladder (up to source 1080p60), or on Linux for Kick the native player (libmpv drawn
 * under the page, see `MpvEngine` and the "Video engine" setting). Volume, mute and quality preference persist in settings. As
 * the mini player (`mini`) it drops its controls; the mini player draws its own.
 */
export function NativePlayer({ slug, mini = false, background = false }: { slug: string; mini?: boolean; background?: boolean }) {
  // `slug` is a channel key: a Twitch stream plays here too, without Kick's rewind, clips and watch tracking.
  const channel = useWebChannel(slug);
  const source = usePlaybackSource(slug);
  const isKick = isKickKey(slug);
  const [ad, setAd] = useState(false);
  const autoplay = useSettings((s) => s.autoplay);
  const sound = useChannelSound(slug);
  const { volume, muted } = sound;
  // Volume is shared with clips, so changing it in an open clip must not unmute the ducked stream.
  const ducked = usePlaybackStats((s) => s.ducked);
  const silenced = usePlaybackStats((s) => s.silenced);
  // Kept in a panel behind the one in front (`background`): plays on and is heard, but is not counted as watched (Kick counts one
  // stream at a time) and publishes nothing.
  const session = useKickSession((s) => s.status);
  const lowLatency = useSettings((s) => s.lowLatency);
  const fitClass = useVideoFitClass();
  const videoFit = useSettings((s) => s.videoFit);

  const containerRef = useRef<HTMLDivElement>(null);
  // The same box as state, for the video hole (it follows this element).
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const attachContainer = useCallback((element: HTMLDivElement | null) => {
    containerRef.current = element;
    setContainer(element);
  }, []);
  // Which engine plays: read once per stream load (the setting applies to the next one); null while the backend is asked whether
  // the native player can run. A native player that fails to start falls back to hls.js for the rest of the session.
  const [engineKind, setEngineKind] = useState<EngineKind | null>(() =>
    engineKnownNow({ platform, isKick, setting: useSettings.getState().videoEngine }),
  );
  useEffect(() => {
    if (engineKind !== null) return;
    let cancelled = false;
    void nativePlayerAvailable().then((nativeAvailable) => {
      if (!cancelled) setEngineKind(chooseEngine({ platform, isKick, nativeAvailable, setting: useSettings.getState().videoEngine }));
    });
    return () => {
      cancelled = true;
    };
  }, [engineKind, isKick]);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [engine, setEngine] = useState<PlaybackEngine | null>(null);
  // mpv draws under the page: the page stays transparent over this box, which tells the backend where to draw.
  useVideoHole(container, engine instanceof MpvEngine ? { player: engine.player, radius: 0, z: mini ? 1 : 0 } : null);
  // A drop that makes a multistream skips the glide for it (there is no <video> to glide into the tile).
  useEffect(() => (engine?.kind === "mpv" ? registerNativePlayer(slug) : undefined), [engine, slug]);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  // Playback speed while rewound; back at live it returns to 1× (the latency reducer owns the rate there).
  const [rewindSpeed, setRewindSpeed] = useState(1);
  const rewindSpeedRef = useRef(1);
  rewindSpeedRef.current = rewindSpeed;
  const audioQuality = useSettings((s) => s.audioModeQuality);
  /** Alt+C / the controls button override the setting for this fullscreen session. */
  // The toggle in fullscreen (button, Alt+C) is saved, so the next fullscreen keeps it.
  const chatOverlay = useSettings((s) => s.fullscreenChat);
  const toggleChatOverlay = () => updateSettings({ fullscreenChat: !chatOverlay });

  const [osd, setOsd] = useState<OsdEvent | null>(null);
  const hoveredRef = useRef(false);
  // DVR rewind source takes 3 Kick requests (v2 videos, v1 videos, /playback); wait until the viewer actually stays.
  const recording = useLiveRecording(slug, useSettled(slug, 5_000) && isKick && source.data?.live === true);
  const recordingUrl = recording.data?.sourceUrl ?? null;

  const loadedRef = useRef(false);
  const attemptRef = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refetchRef = useRef(source.refetch);
  useEffect(() => {
    refetchRef.current = source.refetch;
  }, [source.refetch]);

  const startPlayback = useCallback(
    (target: HTMLVideoElement) => {
      if (!autoplay) return;
      target.play().catch((error: unknown) => {
        // Autoplay with sound was blocked: start muted and offer to unmute.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setMediaSound(target, { muted: true });
          setAutoplayMuted(true);
          void target.play().catch(() => undefined);
        }
      });
    },
    [autoplay],
  );

  // Going on in a multistream tile: the video and engine are parked before React takes the player out of the page (a layout cleanup
  // runs while the elements are still in it, so the video never stops), and the engine's own cleanup then leaves them alone.
  // The native player has no <video> a tile could take: it is held, still playing, until the tile's own video plays, then closed
  // (see playerHandoff). Its hole closes with this box, so meanwhile it is heard, not seen: the tile shows its spinner there.
  const engineRef = useRef<PlaybackEngine | null>(null);
  const handedOn = useRef(false);
  useLayoutEffect(
    () => () => {
      const current = engineRef.current;
      if (!current) return;
      const handed = current.kind === "mpv" ? holdUntilTilePlays(slug, current) : video !== null && parkPlayer(slug, current, video);
      if (handed) handedOn.current = true;
    },
    [video, slug],
  );

  // One engine per mounted player (the component is keyed by slug). The <video> only matters to hls.js: the one shown while the
  // engine is being chosen goes away for mpv, which must not recreate the native player.
  const hlsVideo = engineKind === "hls" ? video : null;
  useEffect(() => {
    if (engineKind === null || (engineKind === "hls" && !hlsVideo)) return;
    let disposed = false;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;

    const reloadWithFreshUrl = () => {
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
        } else if (result.data?.live === false) {
          setReconnecting(false); // Offline overlay takes over; the query polls for go-live.
        } else {
          reloadWithFreshUrl();
        }
      }, delay);
    };

    // Twitch has no low-latency parts: its playlist is played at the normal live offset.
    const options = { preference: useSettings.getState().quality, lowLatency: lowLatency && isKick };
    let created: PlaybackEngine;
    if (engineKind === "mpv") {
      const handlers: EngineHandlers = {
        onQualities: setQualities,
        onLevelPlaying: setPlayingLevel,
        onNeedsNewSource: reloadWithFreshUrl,
        onFatal: () => {
          if (disposed) return;
          markNativePlayerFailed();
          setEngineKind("hls");
        },
      };
      // One still playing on for a multistream tile closes now, before this one opens: two streams would be heard.
      releaseHeldPlayer();
      // Without autoplay the native player's first open starts paused.
      created = new MpvEngine(handlers, { ...options, autoplay });
    } else {
      const video = hlsVideo;
      if (!video) return;
      const onTwitchAd = twitchAdHandler(
        parseChannelKey(slug).slug,
        setAd,
        (url) => created.load(url),
        () => !disposed,
      );
      created = new HlsEngine(
        video,
        {
          onQualities: (list) => {
            setQualities(list);
            startPlayback(video);
          },
          onLevelPlaying: setPlayingLevel,
          onNeedsNewSource: reloadWithFreshUrl,
          onAd: isKick ? undefined : onTwitchAd,
        },
        options,
      );
    }
    engineRef.current = created;
    setEngine(created);
    return () => {
      disposed = true;
      clearTimeout(reloadTimer);
      if (engineRef.current === created) engineRef.current = null;
      if (!handedOn.current) created.destroy();
      loadedRef.current = false;
      setEngine(null);
      setQualities([]);
      setAd(false);
    };
  }, [engineKind, hlsVideo, lowLatency, startPlayback, autoplay, isKick, slug]);

  // A new engine (e.g. after a low-latency toggle) starts in the same mode.
  useEffect(() => {
    engine?.setAudioOnly(audioOnly, audioQuality);
  }, [engine, audioOnly, audioQuality]);

  useEffect(() => {
    engine?.setRecording(recordingUrl);
  }, [engine, recordingUrl]);

  // Load once per session. Refetches return a re-signed URL; reloading on each
  // would interrupt playback, so a new URL is only used after a failure.
  const playbackUrl = source.data?.live ? source.data.playbackUrl : null;
  useEffect(() => {
    if (!engine || !playbackUrl || loadedRef.current) return;
    loadedRef.current = true;
    engine.load(playbackUrl);
  }, [engine, playbackUrl]);

  useAudioEnhancer(video);

  // Muted for autoplay stays muted (`startPlayback` muted it) until the viewer unmutes.
  useEffect(() => {
    // A clip open in front silences the stream there, not the other panels.
    engine?.setVolume(volume, autoplayMuted || muted || silenced || (ducked && !background));
  }, [engine, volume, muted, silenced, ducked, autoplayMuted, background]);

  // The tab of its panel shows that it plays, and mutes it.
  const playing = source.data?.live === true && !paused;
  useEffect(() => {
    if (!playing) return;
    setPlaying(slug, true);
    return () => setPlaying(slug, false);
  }, [playing, slug]);

  // Watching counts on Kick (daily reward, drops) while the live stream plays; tracked natively.
  const tracking = isKick && session === "connected" && source.data?.live === true && !paused && !background;
  // Time watched, kept on this computer for SideKick Wrapped.
  useWatchActivity(slug, source.data?.live === true && !paused && !background, () => engine?.position ?? null);
  useEffect(() => {
    if (!tracking) return;
    void call("watch_tracking", { slug }).catch(() => undefined);
    return () => void call("watch_tracking", { slug: null }).catch(() => undefined);
  }, [tracking, slug]);

  useEffect(() => {
    if (!engine) return;
    const offPlaying = engine.on("playing", () => {
      setPaused(false);
      setBuffering(false);
      setReconnecting(false);
      attemptRef.current = 0;
    });
    const offPause = engine.on("pause", () => setPaused(true));
    const offWaiting = engine.on("waiting", () => setBuffering(true));
    return () => {
      offPlaying();
      offPause();
      offWaiting();
    };
  }, [engine]);

  useEffect(() => {
    if (background) return;
    publishVideo(video);
    return () => publishVideo(null);
  }, [video, background]);

  // The rewound chat replay follows the <video>, or with the native player (no <video>) the engine's clock.
  const mpvEngine = engine?.kind === "mpv" ? engine : null;
  // No <video> with mpv, so the enhancer works through mpv's own audio filters there.
  useNativeAudioEnhancer(engine instanceof MpvEngine ? engine : null);
  // Nor anything for `fitClass` to size: mpv fits the picture itself.
  useEffect(() => {
    if (engine instanceof MpvEngine) engine.setFit(videoFit);
  }, [engine, videoFit]);
  useEffect(() => {
    if (background) return;
    publishClock(video ? videoClock(video) : mpvEngine ? engineClock(mpvEngine) : null);
    return () => publishClock(null);
  }, [video, mpvEngine, background]);

  // Background throttling can leave us far behind live; resync on return.
  useEffect(() => {
    if (!engine) return;
    const onVisibility = () => {
      if (!document.hidden && !engine.paused && !engine.timeshifted && (engine.latency ?? 0) > RESYNC_AFTER_HIDDEN_S) engine.goLive();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [engine]);

  // Four times a second: measure the buffer, steer playback toward the live
  // edge (latency reducer) and share the numbers with the chat header.
  // The native player has no <video>: mpv gets itself going after a stall (its `paused-for-cache` is the "waiting" below), and a
  // skip restarts its loader further on.
  useEffect(() => {
    const media = engine?.kind === "hls" ? video : null;
    if (!engine || (engine.kind === "hls" && !media)) return;
    // Behind another panel it is steered all the same, but the numbers shown are those of the stream in front.
    const front = !background;
    if (front) publishJumpToLive(() => engine.goLive());
    const reducer = new LatencyReducer(reducerModeFor(engine.kind));
    const flow = new StreamFlow(slug);
    if (front) {
      publishFlow(flow);
      publishResetStability(() => {
        reducer.reset();
        flow.forget();
      });
    }
    const watchdog = new PlayheadWatchdog();
    let started = false;
    const offPlaying = engine.on("playing", () => {
      started = true;
    });
    // Only a buffer that ran dry calls for a bigger safety margin; a decoder
    // stuck with data ahead is the watchdog's job.
    const offWaiting = engine.on("waiting", () => {
      const playhead = media ? media.currentTime : (engine.position ?? 0) / 1000;
      if (started && !media?.seeking && ranDry(engine.arrivedEnd, playhead)) reducer.onStall(performance.now());
    });
    let rewound = false;
    const timer = setInterval(() => {
      // Far enough back that live chat no longer matches the picture: the chat replays what was said then.
      const back = front && engine.timeshifted && (engine.behind ?? 0) > REWIND_CHAT_S;
      if (back !== rewound) {
        rewound = back;
        publishRewind(back ? { slug, at: () => engine.position } : null);
      }
      const settings = useSettings.getState();
      const ahead = engine.bufferAhead();
      const playing = !engine.paused && !media?.seeking;
      const now = performance.now();
      if (media) {
        const nudge = watchdog.tick({ readyState: media.readyState, ahead, playing, now });
        if (nudge > 0) {
          media.currentTime += nudge;
          return;
        }
      }
      // The startup trim moved the playhead: `ahead` above predates the seek, so end this tick.
      if (engine.sample()) return;
      // A clip's moment asked for from its end screen, once the stream plays and can rewind.
      if (front && !mini && started && engine.canRewind) {
        const wallMs = takeRewindRequest(slug);
        if (wallMs !== null) engine.seekToWall(wallMs);
      }
      // Behind live on purpose (rewound, or the recording): nothing to steer.
      const steer = !engine.timeshifted;
      const speed = rewindSpeedRef.current;
      if (steer && speed !== 1) setRewindSpeed(1);
      // Sped up to the end of the recording (it lags live): carry on from the live stream.
      if (!steer && speed > 1 && playing && ahead != null && ahead < 1 && (engine.behind ?? Infinity) < CATCH_UP_LIVE_S) {
        engine.returnToLive();
      }
      const arrived = steer && !engine.paused ? engine.arrivedEnd : undefined;
      flow.measure(now, arrived);
      const limits = reducerSettings(settings, flow);
      const out = reducer.tick({ ahead, playing: playing && steer, now, segmentDuration: engine.segmentDuration }, limits);
      // Twitch sends whole 2 s segments with no prefetch (stays at 1×); Kick chases continuously on Windows and with mpv; with
      // hls.js on Linux it is skip-only, rate stays 1× (every playbackRate write is a flushing GStreamer seek).
      const chase = shouldChaseLatency(settings.latencyReducer, isKick);
      const rate = !steer ? speed : chase ? out.rate : 1;
      if (chase && out.skip > 0) {
        if (media) media.currentTime += out.skip;
        else if (engine instanceof MpvEngine) engine.skipAhead(out.skip);
      }
      if (engine.rate !== rate) engine.setRate(rate);
      // Not before the first picture: nothing plays yet, and an empty buffer would be drawn as a dropout.
      if (started && arrived !== undefined) flow.record({ at: now, ahead: Math.max(0, ahead ?? 0) });
      if (front && !document.hidden) {
        publishSample({
          bufferLatency: out.latency ?? null,
          endToEndLatency: engine.latency,
          playbackRate: rate,
          unstable: reducer.unstable,
          goodUpTo: limits.maxThreshold + (limits.automatic ? 0 : reducer.safetyMargin),
        });
      }
    }, LATENCY_SAMPLE_MS);
    return () => {
      clearInterval(timer);
      offPlaying();
      offWaiting();
      engine.setRate(1);
      if (!front) return;
      publishSample(null);
      publishJumpToLive(null);
      publishResetStability(null);
      publishFlow(null);
      if (rewound) publishRewind(null);
    };
  }, [engine, video, slug, mini, background]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      clearTimeout(idleTimer.current);
    };
  }, []);

  // Leaving fullscreen via Esc ends element fullscreen only; restore the window too.
  const wasFullscreen = useRef(false);
  useEffect(() => {
    if (wasFullscreen.current && !fullscreen) {
      void exitVideoFullscreen();
    }
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);

  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (!container) return;
    void (fullscreen ? exitVideoFullscreen() : enterVideoFullscreen(container));
  };

  const togglePlay = () => {
    if (!engine) return;
    if (engine.paused) void engine.play().catch(() => undefined);
    else engine.pause();
  };

  const revealControls = () => {
    setControlsVisible(true);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_IDLE_MS);
  };

  const osdId = useRef(0);
  const stepVolume = (direction: 1 | -1) => {
    const from = muted || autoplayMuted ? 0 : volume;
    const next = steppedVolume(from, direction);
    setAutoplayMuted(false);
    setChannelSound(slug, { volume: next, muted: next === 0 });
    setOsd({ id: ++osdId.current, kind: "volume", volume: next, muted: next === 0 });
  };
  const stepTime = (direction: 1 | -1, seconds = SEEK_STEP_S) => {
    if (!engine) return;
    // Forward only means something while behind live.
    if (direction > 0 && !engine.timeshifted) return;
    engine.seekBy(direction * seconds);
    setOsd({ id: ++osdId.current, kind: "seek", seconds: direction * seconds });
  };

  // Player keys work while the player has focus or the pointer is over it
  // (like the usual web players), never while typing.
  const keyHandlerRef = useRef<(event: globalThis.KeyboardEvent) => void>(() => undefined);
  keyHandlerRef.current = (event) => {
    const container = containerRef.current;
    if (!container || mini || isTyping(event.target)) return;
    const hotkey = hotkeyPressed(event);
    // The app stops what the web view does with Ctrl, Alt and F keys that are a shortcut (useGlobalShortcuts); they still count here.
    if (event.defaultPrevented && !(hotkey && (event.ctrlKey || event.altKey || /^F\d/.test(event.key)))) return;
    const active = document.activeElement;
    const focused = active !== null && container.contains(active);
    const idle = active === null || active === document.body;
    if (!focused && !(hoveredRef.current && idle) && document.fullscreenElement !== container) return;
    // Space/Enter on a focused control button belong to that button.
    const onControl = event.target instanceof HTMLElement && event.target !== container && container.contains(event.target);
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;
    // Big Picture: Ctrl + arrows is volume and time wherever the focus is; plain arrows on a control button move between the controls
    // (see features/bigpicture).
    const ctrlArrow =
      bigPictureActive() && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.startsWith("Arrow");
    if (onControl && event.key.startsWith("Arrow") && bigPictureActive() && !ctrlArrow) return;

    if ((plain && event.key === " " && !onControl) || hotkey === "play") {
      event.preventDefault();
      togglePlay();
    } else if ((plain || ctrlArrow) && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      stepVolume(event.key === "ArrowUp" ? 1 : -1);
    } else if ((plain || ctrlArrow) && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      stepTime(event.key === "ArrowRight" ? 1 : -1, seekSeconds(event, SEEK_STEP_S));
      // Big Picture: winding the time moves to the timeline, which then stays on screen while you keep going.
      if (bigPictureActive() && event.target === container) {
        setTimeout(() => container.querySelector<HTMLElement>("[data-player-timeline]")?.focus(), 60);
      }
    } else if (hotkey === "mute") {
      setChannelSound(slug, { muted: !muted });
      setOsd({ id: ++osdId.current, kind: "volume", volume, muted: !muted });
    } else if (hotkey === "fullscreen") {
      toggleFullscreen();
    } else if (hotkey === "chatOverVideo" && fullscreen) {
      event.preventDefault();
      toggleChatOverlay();
    } else {
      return;
    }
    revealControls();
  };
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const unmuteAfterAutoplay = () => {
    setAutoplayMuted(false);
    setChannelSound(slug, { muted: false });
  };

  const offline = source.data?.live === false;
  const offlineBanner = channel.data?.about.offlineBannerUrl ?? null;
  const loadFailed = isKick && !channel.data && channel.error;
  const bigPicture = useUi((s) => s.bigPicture);
  // Big Picture: while the focus is on the timeline, a button or the top bar, the controls stay up.
  const [focusOnControls, setFocusOnControls] = useState(false);
  const showControls = controlsVisible || paused || menuOpen || (bigPicture && focusOnControls);

  return (
    <div
      ref={attachContainer}
      // Its black ground goes see-through while mpv draws under it (index.css); the overlays in it still draw over the video.
      data-hole-path
      tabIndex={0}
      data-bp-own-arrows={mini ? undefined : ""}
      onKeyDown={mini ? undefined : (event) => playerVerticalNav(event, containerRef.current)}
      onMouseMove={revealControls}
      // Big Picture: moving the focus onto the video or its controls (Tab, arrows) brings the controls up.
      onFocus={
        bigPicture && !mini
          ? (event) => {
              revealControls();
              setFocusOnControls(event.target !== event.currentTarget);
            }
          : undefined
      }
      onBlur={bigPicture && !mini ? () => setFocusOnControls(false) : undefined}
      onMouseEnter={() => (hoveredRef.current = true)}
      onMouseLeave={() => {
        hoveredRef.current = false;
        setControlsVisible(false);
      }}
      className={cn("relative size-full overflow-hidden bg-black outline-none", !showControls && "cursor-none")}
      aria-label={t("{slug} stream", { slug: slug })}
    >
      {/* mpv draws the picture under the page, behind this box; no <video> then, so nothing plays twice. */}
      {engineKind === "mpv" ? (
        <div onDoubleClick={mini ? undefined : toggleFullscreen} className="size-full" />
      ) : (
        <video
          ref={setVideo}
          playsInline
          onDoubleClick={mini ? undefined : toggleFullscreen}
          className={cn("size-full", fitClass, (offline || audioOnly) && "invisible")}
        />
      )}

      {audioOnly && !offline && (
        <Overlay>
          {(channel.data?.about.offlineBannerUrl ?? channel.data?.about.bannerUrl) && (
            <img
              src={channel.data?.about.offlineBannerUrl ?? channel.data?.about.bannerUrl ?? undefined}
              alt=""
              draggable={false}
              className="absolute inset-0 -z-10 size-full object-cover opacity-25 blur-sm"
            />
          )}
          <Headphones className="mb-2 size-8 text-signal" />
          <p className="text-[0.8125rem] font-semibold text-paper">{t("Audio only")}</p>
          <p className="text-xs text-fog">{t("The video is hidden and a low quality loads, to save data and CPU.")}</p>
          <Button size="sm" className="mt-2" onClick={() => setAudioOnly(false)}>
            {t("Show video")}
          </Button>
        </Overlay>
      )}

      {offline ? (
        <Overlay>
          {offlineBanner && (
            <img src={offlineBanner} alt="" draggable={false} className="absolute inset-0 -z-10 size-full object-cover opacity-50" />
          )}
          <p className="text-[0.8125rem] font-semibold text-paper">
            {slug} {t("is offline")}
          </p>
          <p className="text-xs text-fog">{t("Playback starts here automatically when the stream goes live.")}</p>
        </Overlay>
      ) : loadFailed ? (
        <Overlay>
          <p className="text-[0.8125rem] font-semibold text-paper">{t("The stream couldn't load")}</p>
          <p className="text-xs text-fog">{describeError(channel.error)}</p>
          <Button size="sm" className="mt-2" onClick={() => void channel.refetch()}>
            {t("Try again")}
          </Button>
        </Overlay>
      ) : (
        (buffering || reconnecting) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
            <span className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
            {reconnecting && <span className="text-xs text-mist">{t("Reconnecting to the stream…")}</span>}
          </div>
        )
      )}

      {autoplayMuted && !offline && (
        <button
          type="button"
          onClick={unmuteAfterAutoplay}
          className="absolute top-3 left-3 rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-paper hover:bg-black/85"
        >
          {t("Click to unmute")}
        </button>
      )}

      {engine && (video || engine.kind === "mpv") && !offline && !mini && (
        <PlayerControls
          // No <video> with mpv: song recognition and the browser's picture in picture are hidden.
          video={engine.kind === "mpv" ? null : video}
          engine={engine}
          qualities={qualities}
          playingLevel={playingLevel}
          paused={paused}
          fullscreen={fullscreen}
          visible={showControls}
          audioOnly={audioOnly}
          onToggleAudioOnly={() => setAudioOnly(!audioOnly)}
          chatOverlay={chatOverlay}
          onToggleChatOverlay={toggleChatOverlay}
          onToggleFullscreen={toggleFullscreen}
          onMenuOpenChange={setMenuOpen}
          recordingStartedAt={recording.data?.startedAt ?? null}
          onSeek={(seconds) => stepTime(seconds > 0 ? 1 : -1, Math.abs(seconds))}
          rewindSpeed={{ value: rewindSpeed, onChoose: setRewindSpeed }}
          volume={{ volume, muted, set: (v, m) => setChannelSound(slug, { volume: v, muted: m }) }}
          volumeLock={{ locked: sound.locked, toggle: () => toggleChannelVolumeLock(slug) }}
          slug={isKick ? slug : undefined}
          onClip={
            isKick && session === "connected" && source.data?.live === true
              ? () => openClipCreator(slug, liveClipSource(engine, recording.data?.startedAt ?? null))
              : undefined
          }
        />
      )}

      {ad && !offline && !mini && (
        <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-amber px-1.5 py-0.5 text-2xs font-semibold text-black">
          {t("Ad")}
        </span>
      )}
      {bigPicture && !mini && !offline && <BigPictureOverlay slug={slug} visible={showControls} />}

      {!mini && !offline && <PlayerOsd event={osd} />}

      {fullscreen && chatOverlay && !offline && <FullscreenChat slug={slug} />}
    </div>
  );
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

function Overlay({ children }: { children: ReactNode }) {
  return <div className="absolute inset-0 isolate flex flex-col items-center justify-center gap-1 text-center">{children}</div>;
}
