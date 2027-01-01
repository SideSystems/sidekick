import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ListMusic, Pause, Play, Radio, Repeat, Repeat1, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from "lucide-react";
import { Popover } from "@/components/Popover";
import { SocialIcon } from "@/components/SocialIcon";
import { TitleMarquee } from "@/components/TitleMarquee";
import { duckLiveAudio } from "@/features/player/playbackStats";
import { WHEEL_STEP_DELTA } from "@/features/player/PlayerControls";
import { steppedVolume } from "@/features/player/volumeStep";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { openExternal } from "@/lib/open";
import {
  answerPlaying,
  cycleRepeat,
  closeSong,
  followWidget,
  playQueued,
  seekSong,
  setSongSound,
  skipSong,
  tellPlaying,
  toggleSong,
  useSongPlayer,
  watchPlayingElsewhere,
} from "./songPlayer";
import { t } from "@/i18n";

const ICON =
  "flex size-8 shrink-0 items-center justify-center rounded-full text-mist transition-[color,scale] duration-150 ease-out hover:text-paper active:scale-90";
const TIME = "font-mono text-2xs text-fog tabular select-none";
/** The song's times: no room for them beside the buttons in the narrowest window. */
const SONG_TIME = cn(TIME, "invisible @min-[18rem]:visible");

/** SoundCloud's pictures come 100 px wide; the address names the size. */
const sharp = (artwork: string) => artwork.replace("-large.", "-t200x200.");

/**
 * The song picked in chat, in a bar along the window's bottom: the song, its controls and the rest side by side, in a narrow (chat) window
 * the controls in a row of their own. SoundCloud's own player makes the sound, out of sight.
 */
export function SongBar() {
  const song = useSongPlayer((s) => s.song);
  const failed = useSongPlayer((s) => s.failed);
  const list = useSongPlayer((s) => s.queue.length > 1);
  const player = song?.player;
  const frame = useRef<HTMLIFrameElement>(null);
  const bar = useRef<HTMLElement>(null);
  const [brokenArtwork, setBrokenArtwork] = useState<string | null>(null);
  const playing = useSongPlayer((s) => s.playing);
  useEffect(() => {
    tellPlaying(playing);
    if (playing) return () => tellPlaying(false);
  }, [playing]);
  useEffect(() => answerPlaying(), []);
  useEffect(() => (player && frame.current ? followWidget(frame.current) : undefined), [player]);
  // The mini player keeps above it: one row or two, as the window's width gives.
  const shown = song !== null;
  useLayoutEffect(() => {
    const element = bar.current;
    if (!shown || !element) return;
    const measure = () => useSongPlayer.setState({ barHeight: element.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      useSongPlayer.setState({ barHeight: 0 });
    };
  }, [shown]);
  if (!song) return null;

  return (
    <section
      ref={bar}
      aria-label={t("Song player")}
      className="@container relative z-[45] shrink-0 border-t border-seam bg-graphite transition-[opacity,translate] duration-300 ease-[var(--ease-out-quick)] motion-safe:starting:translate-y-3 starting:opacity-0"
    >
      {/* Clipped, not shrunk: what the player loads of a playlist may depend on its size. */}
      <div aria-hidden className="pointer-events-none absolute bottom-0 left-0 size-px overflow-hidden opacity-0">
        <iframe
          key={song.player}
          ref={frame}
          src={song.player}
          title="SoundCloud"
          tabIndex={-1}
          className="h-[150px] w-[300px] border-0"
          allow="autoplay; encrypted-media"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {/* The picture's colours, spilling into the bar. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_right,#000,transparent_min(32rem,90%))]"
      >
        {song.artwork && (
          <img
            key={song.artwork}
            src={song.artwork}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute -top-1/2 -left-8 h-[200%] w-[30rem] object-cover opacity-30 blur-2xl saturate-150 transition-opacity duration-500 starting:opacity-0"
          />
        )}
      </div>
      <div className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 pt-2.5 pb-2 @min-[44rem]:h-[72px] @min-[44rem]:grid-cols-[minmax(0,1fr)_minmax(0,40%)_minmax(0,1fr)] @min-[44rem]:gap-x-5 @min-[44rem]:px-4 @min-[44rem]:py-0">
        <button
          type="button"
          onClick={() => void openExternal(song.url)}
          title={t("Open on {v1}: {v2}", { v1: "SoundCloud", v2: [song.title, song.by].filter(Boolean).join(" · ") })}
          className="group/chip flex max-w-full min-w-0 items-center gap-3 justify-self-start text-left"
        >
          <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#ff5500] text-white shadow-[0_4px_12px_rgb(0_0_0/0.45)] @min-[44rem]:size-[52px]">
            <SocialIcon platform="soundcloud" className="size-6" />
            {song.artwork && song.artwork !== brokenArtwork && (
              <img
                key={song.artwork}
                src={sharp(song.artwork)}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setBrokenArtwork(song.artwork)}
                className="absolute inset-0 size-full object-cover transition-opacity duration-300 starting:opacity-0"
              />
            )}
            <span aria-hidden className="absolute inset-0 rounded-md ring-1 ring-white/10 ring-inset" />
          </span>
          <span key={song.title} className="min-w-0 transition-opacity duration-300 starting:opacity-0">
            <span className="block text-[0.8125rem] font-semibold text-paper">
              <TitleMarquee>{song.title}</TitleMarquee>
            </span>
            <span className={cn("mt-0.5 flex items-center gap-1.5 text-2xs", failed ? "text-alert" : "text-mist")}>
              <SocialIcon platform="soundcloud" className="size-3.5 shrink-0 text-[#ff5500]" />
              <span className="truncate">{failed ? t("This song can't be played here.") : (song.by ?? "SoundCloud")}</span>
            </span>
          </span>
        </button>
        <div className="col-span-2 row-start-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center @min-[44rem]:col-span-1 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1 @min-[44rem]:grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] @min-[44rem]:gap-x-2">
          <div className="relative col-start-2 row-start-1 flex items-center gap-3 justify-self-center">
            {list && (
              <button type="button" onClick={() => skipSong(-1)} aria-label={t("Previous")} title={t("Previous")} className={ICON}>
                <SkipBack className="size-[18px] fill-current" />
              </button>
            )}
            <PlayButton />
            {list && (
              <button type="button" onClick={() => skipSong(1)} aria-label={t("Next")} title={t("Next")} className={ICON}>
                <SkipForward className="size-[18px] fill-current" />
              </button>
            )}
            <RepeatButton list={list} />
          </div>
          <SongProgress key={song.title} />
        </div>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-0.5 @min-[44rem]:col-start-3">
          <StreamSound />
          <SongVolume />
          {list && (
            <Popover
              label={t("Queue")}
              // Above the bar, its right edge in line with the close button's.
              className="top-auto -right-[34px] bottom-full mt-0 mb-7 w-[22rem] max-w-[calc(100vw-1.5rem)] origin-bottom-right"
              trigger={(open) => (
                <span title={t("Queue")} className={cn(ICON, open && "text-signal hover:text-signal")}>
                  <ListMusic className="size-[18px]" />
                </span>
              )}
            >
              {() => <SongQueue />}
            </Popover>
          )}
          <button type="button" onClick={closeSong} aria-label={t("Close")} title={t("Close")} className={ICON}>
            <X className="size-[18px]" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Play turning into pause, with a ring going round it until the song is heard. */
function PlayButton() {
  const playing = useSongPlayer((s) => s.playing);
  const loading = useSongPlayer((s) => s.loading);
  const on = playing || loading;
  const icon = "absolute size-4 fill-current transition-[opacity,scale] duration-150 ease-out";
  return (
    <button
      type="button"
      onClick={toggleSong}
      aria-label={on ? t("Pause") : t("Play")}
      aria-busy={loading}
      title={on ? t("Pause") : t("Play")}
      className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-paper text-ink transition-[scale] duration-150 ease-out hover:scale-105 active:scale-95"
    >
      <Pause className={cn(icon, !on && "scale-75 opacity-0")} />
      <Play className={cn(icon, "translate-x-px", on && "scale-75 opacity-0")} />
      {loading && <span aria-hidden className="absolute -inset-1 animate-spin rounded-full border-2 border-transparent border-t-signal" />}
    </button>
  );
}

/** Beside the centred buttons, so they stay in the middle. */
function RepeatButton({ list }: { list: boolean }) {
  const repeat = useSongPlayer((s) => s.repeat);
  const on = repeat !== "off";
  const one = repeat === "one" || (on && !list);
  const Icon = one ? Repeat1 : Repeat;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t("Repeat")}
      title={one ? t("Repeating this song") : on ? t("Repeating the playlist") : t("Repeat")}
      onClick={cycleRepeat}
      className={cn(ICON, "absolute left-full ml-1 @min-[44rem]:ml-3", on && "text-signal hover:text-signal")}
    >
      <Icon className="size-4" />
      <span
        aria-hidden
        className={cn(
          "absolute bottom-0.5 size-1 rounded-full bg-signal transition-[opacity,scale] duration-150 ease-out",
          !on && "scale-50 opacity-0",
        )}
      />
    </button>
  );
}

/** Slider track of the bar: thin, green with a knob under the pointer. `glide` moves it smoothly between the player's reports. */
function Track({ share, glide = false }: { share: number; glide?: boolean }) {
  const motion = glide && "transition-[width] duration-300 ease-linear";
  return (
    <span className="pointer-events-none relative block h-1 w-full rounded-full bg-white/20">
      <span
        className={cn(
          "relative block h-full rounded-full bg-paper group-focus-within/slider:bg-signal group-hover/slider:bg-signal",
          motion,
        )}
        style={{ width: `${share * 100}%` } as CSSProperties}
      >
        <span className="absolute top-1/2 right-0 size-3 translate-x-1/2 -translate-y-1/2 scale-50 rounded-full bg-paper opacity-0 shadow-[0_1px_4px_rgb(0_0_0/0.5)] transition-[opacity,scale] duration-150 ease-out group-focus-within/slider:scale-100 group-focus-within/slider:opacity-100 group-hover/slider:scale-100 group-hover/slider:opacity-100" />
      </span>
    </span>
  );
}

const SLIDER_INPUT = "absolute inset-0 m-0 size-full cursor-pointer opacity-0";

/**
 * The times and the seek slider: under the buttons, in a narrow window the times beside them and the slider along the bar's top edge.
 * Apart, as it is drawn again all the time.
 */
function SongProgress() {
  const position = useSongPlayer((s) => s.position);
  const duration = useSongPlayer((s) => s.duration);
  const playing = useSongPlayer((s) => s.playing);
  // Dragged: the song is moved on release, not at every step on the way.
  const dragging = useRef(false);
  const [draft, setDraft] = useState<number | null>(null);
  const at = draft ?? position;
  const drop = () => {
    dragging.current = false;
    if (draft !== null) seekSong(draft);
    setDraft(null);
  };
  return (
    <>
      <span
        className={cn(
          SONG_TIME,
          "col-start-1 row-start-1 @min-[44rem]:row-start-2 @min-[44rem]:text-right",
          draft !== null && "text-paper",
        )}
      >
        {formatDuration(at / 1000)}
      </span>
      <span className="group/slider absolute inset-x-0 -top-[7px] flex h-3 items-center @min-[44rem]:relative @min-[44rem]:inset-auto @min-[44rem]:col-start-2 @min-[44rem]:row-start-2 @min-[44rem]:h-4">
        <Track share={duration > 0 ? Math.min(1, at / duration) : 0} glide={playing && draft === null} />
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={1000}
          value={at}
          disabled={duration === 0}
          aria-label={t("Seek")}
          aria-valuetext={formatDuration(at / 1000)}
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={drop}
          onPointerCancel={drop}
          onChange={(e) => (dragging.current ? setDraft(Number(e.target.value)) : seekSong(Number(e.target.value)))}
          className={SLIDER_INPUT}
        />
      </span>
      <span className={cn(SONG_TIME, "col-start-3 row-start-1 text-right @min-[44rem]:row-start-2 @min-[44rem]:text-left")}>
        {formatDuration(duration / 1000)}
      </span>
    </>
  );
}

/** The song's own volume; the wheel over it and the arrow keys step it by 5 %, as in the other players. */
function SongVolume() {
  const sound = useSongPlayer((s) => s.sound);
  const wheel = useRef(0);
  if (!sound) return null;
  const level = sound.muted ? 0 : sound.volume;
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  const label = sound.muted ? t("Unmute") : t("Mute");
  const percent = `${Math.round(level * 100)}%`;
  const set = (volume: number) => setSongSound(volume, volume === 0);
  const step = (direction: 1 | -1) => {
    // Read here: several wheel events can come before the next render.
    const now = useSongPlayer.getState().sound;
    if (now) set(steppedVolume(now.muted ? 0 : now.volume, direction));
  };
  // A touchpad sends many small deltas, which add up to a step.
  const onWheel = (deltaY: number) => {
    wheel.current += deltaY;
    if (Math.abs(wheel.current) < WHEEL_STEP_DELTA) return;
    step(wheel.current < 0 ? 1 : -1);
    wheel.current = 0;
  };
  return (
    <div data-lenis-prevent-wheel onWheel={(e) => onWheel(e.deltaY)} className="hidden items-center @min-[17rem]:flex">
      <button
        type="button"
        onClick={() => setSongSound(sound.volume || 0.5, !sound.muted && sound.volume > 0)}
        aria-label={label}
        title={`${label} · ${percent}`}
        className={ICON}
      >
        <Icon className="size-[18px]" />
      </button>
      <span className="group/slider relative mr-2 hidden h-4 w-16 items-center @min-[22rem]:flex @min-[44rem]:w-24">
        <Track share={level} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={level}
          aria-label={t("Volume")}
          aria-valuetext={percent}
          title={percent}
          onKeyDown={(e) => {
            const up = e.key === "ArrowUp" || e.key === "ArrowRight";
            if (!up && e.key !== "ArrowDown" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            step(up ? 1 : -1);
          }}
          onChange={(e) => set(Number(e.target.value))}
          className={SLIDER_INPUT}
        />
      </span>
    </div>
  );
}

/** In the main window: mutes its stream while a song plays in any window, unless the user keeps its sound. */
export function useSongOverStream(): void {
  const on = useSettings((s) => s.clipWatchStreamSound);
  const playing = useSongPlayer((s) => s.playing || s.elsewhere.length > 0);
  useEffect(() => watchPlayingElsewhere(), []);
  useEffect(() => {
    if (!playing || on) return;
    const release = duckLiveAudio();
    // Not at once: between two tracks the stream would be heard for a moment.
    return () => void setTimeout(release, 500);
  }, [playing, on]);
}

/** Whether the stream is heard under the song: the same choice as with a clip. */
function StreamSound() {
  const on = useSettings((s) => s.clipWatchStreamSound);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={t("Stream sound")}
      title={
        on
          ? t("The stream is heard under the song. Click to mute it while one plays.")
          : t("The stream is muted while a song plays. Click to hear both.")
      }
      onClick={() => updateSettings({ clipWatchStreamSound: !on })}
      className={cn(ICON, "relative", on && "text-signal hover:text-signal")}
    >
      <Radio className="size-[18px]" />
      {!on && <span aria-hidden className="absolute h-[2px] w-5 -rotate-45 rounded-full bg-current ring-2 ring-graphite" />}
    </button>
  );
}

/** The playlist's tracks; a click plays one. */
function SongQueue() {
  const queue = useSongPlayer((s) => s.queue);
  const index = useSongPlayer((s) => s.index);
  const name = useSongPlayer((s) => s.name);
  const playing = useSongPlayer((s) => s.playing);
  const current = useRef<HTMLLIElement>(null);
  // Braces: newer Chromium returns a promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <>
      <div className="flex items-end justify-between gap-3 px-4 pt-3.5 pb-2">
        <div className="min-w-0">
          <p className="text-2xs text-fog">{t("Queue")}</p>
          <p className="truncate text-sm font-semibold text-paper">{name}</p>
        </div>
        <span className={cn(TIME, "shrink-0 pb-0.5")}>
          {index + 1} / {queue.length}
        </span>
      </div>
      <ol data-lenis-prevent className="max-h-[min(24rem,calc(100vh-13rem))] scroll-py-2 overflow-y-auto px-2 pb-2">
        {queue.map((track, i) => {
          const on = i === index;
          const title = track.title ?? t("Track {n}", { n: i + 1 });
          return (
            <li key={i} ref={on ? current : undefined}>
              <button
                type="button"
                aria-current={on || undefined}
                aria-label={on ? undefined : t("Play {title}", { title })}
                onClick={() => (on ? toggleSong() : playQueued(i))}
                className="group/row flex h-[52px] w-full items-center gap-3 rounded-lg px-2 text-left transition-colors duration-150 hover:bg-hover"
              >
                <span className={cn("flex w-4 shrink-0 justify-center", TIME)}>
                  <span className="group-hover/row:hidden group-focus-visible/row:hidden">
                    {on ? <Equalizer playing={playing} /> : i + 1}
                  </span>
                  <span className="hidden text-paper group-hover/row:block group-focus-visible/row:block">
                    {on && playing ? <Pause className="size-3.5 fill-current" /> : <Play className="size-3.5 fill-current" />}
                  </span>
                </span>
                <span className="size-9 shrink-0 overflow-hidden rounded bg-raised">
                  {track.artwork && (
                    <img
                      src={track.artwork}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="size-full object-cover"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[0.8125rem] font-medium", on ? "text-signal" : "text-paper")}>{title}</span>
                  {track.by && <span className="block truncate text-2xs text-fog">{track.by}</span>}
                </span>
                {track.duration !== null && <span className={cn(TIME, "shrink-0")}>{formatDuration(track.duration / 1000)}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Three bars that move while the song plays. */
function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span aria-hidden className="flex h-3 items-end gap-[2px]">
      {[0, 0.25, 0.5].map((delay) => (
        <span
          key={delay}
          data-decor-anim
          style={{ animationDelay: `${delay}s` }}
          className={cn(
            "h-full w-[2px] origin-bottom scale-y-50 rounded-full bg-signal",
            playing && "motion-safe:animate-[eq-bar_0.9s_ease-in-out_infinite]",
          )}
        />
      ))}
    </span>
  );
}
