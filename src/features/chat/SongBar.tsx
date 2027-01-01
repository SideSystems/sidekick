import { useEffect, useRef } from "react";
import { ListMusic, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { isMainWindow } from "@/app/openInApp";
import { Popover } from "@/components/Popover";
import { SocialIcon } from "@/components/SocialIcon";
import { StreamSoundButton } from "@/features/clips/StreamSoundButton";
import { ICON_BUTTON, VolumeControl } from "@/features/player/PlayerControls";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { openExternal } from "@/lib/open";
import {
  closeSong,
  followWidget,
  playQueued,
  seekSong,
  setSongSound,
  skipSong,
  SONG_BAR_HEIGHT,
  toggleSong,
  useSongPlayer,
} from "./songPlayer";
import { t } from "@/i18n";

/** In a narrow window the queue does their work. */
const SKIP_BUTTON = cn(ICON_BUTTON, "hidden @min-[26rem]:flex");

/** The song picked in chat, in a bar along the window's bottom. SoundCloud's own player makes the sound, out of sight. */
export function SongBar() {
  const song = useSongPlayer((s) => s.song);
  const playing = useSongPlayer((s) => s.playing);
  const failed = useSongPlayer((s) => s.failed);
  const sound = useSongPlayer((s) => s.sound);
  const list = useSongPlayer((s) => s.queue.length > 1);
  const player = song?.player;
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => (player && frame.current ? followWidget(frame.current) : undefined), [player]);
  if (!song) return null;

  return (
    <section
      aria-label={t("Song player")}
      style={{ height: SONG_BAR_HEIGHT }}
      className="@container relative z-[45] shrink-0 border-t border-seam bg-graphite motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]"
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
      <div className="flex h-full items-center gap-3 px-3">
        <button
          type="button"
          onClick={() => void openExternal(song.url)}
          title={t("Open on {v1}: {v2}", { v1: "SoundCloud", v2: [song.title, song.by].filter(Boolean).join(" · ") })}
          className="group/song flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#ff5500] text-white">
            <SocialIcon platform="soundcloud" className="size-6" />
            {song.artwork && (
              <img
                key={song.artwork}
                src={song.artwork}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                onError={(e) => e.currentTarget.remove()}
                className="absolute inset-0 size-full object-cover"
              />
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[0.8125rem] font-semibold text-paper group-hover/song:underline">{song.title}</span>
            <span className="flex items-center gap-1.5 text-2xs text-fog">
              <SocialIcon platform="soundcloud" className="size-3.5 shrink-0 text-[#ff5500]" />
              <span className="truncate">{failed ? t("This song can't be played here.") : (song.by ?? "SoundCloud")}</span>
            </span>
          </span>
        </button>
        <div className="flex shrink-0 flex-col items-center @min-[44rem]:w-[38%]">
          <div className="flex items-center gap-1">
            {list && (
              <button type="button" onClick={() => skipSong(-1)} aria-label={t("Previous")} title={t("Previous")} className={SKIP_BUTTON}>
                <SkipBack className="size-4 fill-current" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleSong}
              aria-label={playing ? t("Pause") : t("Play")}
              title={playing ? t("Pause") : t("Play")}
              className="flex size-8 items-center justify-center rounded-full bg-paper text-ink transition-[scale] duration-150 hover:scale-105 active:scale-95"
            >
              {playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 translate-x-px fill-current" />}
            </button>
            {list && (
              <button type="button" onClick={() => skipSong(1)} aria-label={t("Next")} title={t("Next")} className={SKIP_BUTTON}>
                <SkipForward className="size-4 fill-current" />
              </button>
            )}
          </div>
          <SongSeek />
        </div>
        <div className="flex min-w-0 items-center justify-end gap-1 @min-[44rem]:flex-1">
          {/* Mutes the stream while it is there: only as long as the song really plays. */}
          {playing && isMainWindow() && <StreamSoundButton setting="clipWatchStreamSound" />}
          {sound && <VolumeControl own={{ ...sound, set: setSongSound }} />}
          {list && (
            <Popover
              label={t("Queue")}
              // Above the bar, its right edge in line with the close button's.
              className="top-auto -right-10 bottom-full mt-0 mb-4 w-80 max-w-[calc(100vw-1.5rem)] origin-bottom-right"
              trigger={(open) => (
                <span title={t("Queue")} className={cn(ICON_BUTTON, open && "bg-white/10 text-signal")}>
                  <ListMusic className="size-4" />
                </span>
              )}
            >
              {() => <SongQueue />}
            </Popover>
          )}
          <button type="button" onClick={closeSong} aria-label={t("Close")} title={t("Close")} className={ICON_BUTTON}>
            <X className="size-4" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** The playlist's tracks; a click plays one. */
function SongQueue() {
  const queue = useSongPlayer((s) => s.queue);
  const index = useSongPlayer((s) => s.index);
  const current = useRef<HTMLButtonElement>(null);
  // Braces: newer Chromium returns a promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <>
      <p className="flex items-baseline justify-between border-b border-seam px-3 py-2.5 text-[0.8125rem] font-semibold text-paper">
        {t("Queue")}
        <span className="font-mono text-2xs font-normal text-fog tabular">
          {index + 1} / {queue.length}
        </span>
      </p>
      <ol data-lenis-prevent className="max-h-[min(24rem,calc(100vh-10rem))] overflow-y-auto p-1.5">
        {queue.map((track, i) => {
          const on = i === index;
          return (
            <li key={i}>
              <button
                ref={on ? current : undefined}
                type="button"
                aria-current={on || undefined}
                onClick={() => playQueued(i)}
                className={cn(
                  "flex h-12 w-full items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-150 hover:bg-hover",
                  on && "bg-raised",
                )}
              >
                <span className={cn("w-5 shrink-0 text-right font-mono text-2xs tabular", on ? "text-signal" : "text-fog")}>{i + 1}</span>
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
                  <span className={cn("block truncate text-xs font-semibold", on ? "text-signal" : "text-paper")}>
                    {track.title ?? t("Track {n}", { n: i + 1 })}
                  </span>
                  {track.by && <span className="block truncate text-2xs text-fog">{track.by}</span>}
                </span>
                {track.duration !== null && (
                  <span className="shrink-0 font-mono text-2xs text-fog tabular">{formatDuration(track.duration / 1000)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Under the buttons with the times beside it; in a narrow window along the bar's top edge. Apart, as it is drawn again all the time. */
function SongSeek() {
  const position = useSongPlayer((s) => s.position);
  const duration = useSongPlayer((s) => s.duration);
  const time = "hidden w-10 shrink-0 font-mono text-2xs text-fog tabular @min-[44rem]:block";
  return (
    <div className="absolute inset-x-0 -top-1.5 flex items-center gap-2 @min-[44rem]:static @min-[44rem]:w-full">
      <span className={`${time} text-right`}>{formatDuration(position / 1000)}</span>
      <span className="group/seek relative flex h-3 flex-1 items-center">
        <span className="h-1 w-full overflow-hidden rounded-full bg-white/20">
          <span
            className="block h-full bg-paper group-focus-within/seek:bg-signal group-hover/seek:bg-signal"
            style={{ width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%` }}
          />
        </span>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={1000}
          value={position}
          aria-label={t("Seek")}
          aria-valuetext={formatDuration(position / 1000)}
          onChange={(e) => seekSong(Number(e.target.value))}
          className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
        />
      </span>
      <span className={time}>{formatDuration(duration / 1000)}</span>
    </div>
  );
}
