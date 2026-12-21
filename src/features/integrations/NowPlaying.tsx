import { useEffect, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { SocialIcon } from "@/components/SocialIcon";
import { TitleMarquee } from "@/components/TitleMarquee";
import { usePartnerDiscordId } from "@/features/partners/partners";
import { getNowPlaying, type NowPlaying as NowPlayingSong } from "@/kick/thirdParty/lanyard";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { useDemo } from "./nowPlayingDemo";
import { NowPlayingCard, useNowPlayingCard } from "./NowPlayingCard";
import { formatDuration } from "@/lib/format";
import { t } from "@/i18n";

const SPOTIFY_GREEN = "#1db954";
/** How often Lanyard is asked; a song's end triggers an earlier look. */
const POLL_MS = 5_000;

/** The current time, ticking once a second while `active`. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** Three bars that move while the song plays. */
function Equalizer() {
  return (
    <span className="flex h-3 items-end gap-[2px]" aria-hidden>
      {[0, 0.25, 0.5].map((delay) => (
        <span
          key={delay}
          data-decor-anim
          style={{ animationDelay: `${delay}s`, backgroundColor: SPOTIFY_GREEN }}
          className="h-full w-[2px] origin-bottom scale-y-50 rounded-full motion-safe:animate-[eq-bar_0.9s_ease-in-out_infinite]"
        />
      ))}
    </span>
  );
}

/**
 * What the streamer is listening to on Spotify (from their Discord presence, through Lanyard), as a pill among the stream's tags in the
 * channel header: cover, title and artist, and a fill that follows how far the song is. Nothing shows while they are not listening, or
 * when the channel is not a partner with a connected Discord (see features/partners).
 */
export function NowPlaying({
  slug,
  variant,
  always = false,
  large = false,
  plain = false,
  compact = false,
}: {
  slug: string;
  variant: "pill" | "vinyl";
  /** Shows the pill whatever form the viewer chose, unless they turned it off (the Big Picture overlay has no header to put it in). */
  always?: boolean;
  /** A bigger pill, for a screen seen from a distance. */
  large?: boolean;
  /** No background or outline: the cover and the words, with a thin line under them that fills as the song goes. */
  plain?: boolean;
  /** For a row of buttons: the record is drawn about the height of one. */
  compact?: boolean;
}) {
  // Both places ask for this; only the one the viewer chose shows, and only that one fetches.
  const style = useSettings((s) => s.nowPlayingStyle);
  const demo = useDemo((s) => s.song);
  const partnerDiscordId = usePartnerDiscordId(slug);
  const discordId = !demo && (style === variant || (always && style !== "off")) ? partnerDiscordId : null;
  const playing = useQuery({
    queryKey: ["now-playing", discordId],
    queryFn: () => getNowPlaying(discordId as string),
    enabled: discordId !== null,
    refetchInterval: POLL_MS,
    staleTime: POLL_MS / 2,
    retry: false,
  });
  const song = demo ?? playing.data ?? null;
  const now = useNow(song !== null);
  const endsAt = song?.endsAt;
  const refetch = playing.refetch;
  const card = useNowPlayingCard();

  // The song ends: ask again right away instead of waiting for the next round.
  useEffect(() => {
    if (!endsAt) return;
    const timer = window.setTimeout(() => void refetch(), Math.max(1500, endsAt - Date.now() + 1500));
    return () => window.clearTimeout(timer);
  }, [endsAt, refetch]);

  if (!song) return null;
  const total = song.endsAt - song.startsAt;
  const elapsed = Math.min(total, Math.max(0, now - song.startsAt));
  const progress = `${formatDuration(Math.floor(elapsed / 1000))} / ${formatDuration(Math.round(total / 1000))}`;
  const { url } = song;
  const title = t("Listening now: {track} · {artist}{v3} ({progress})", {
    track: song.track,
    artist: song.artist,
    v3: song.album ? ` · ${song.album}` : "",
    progress: progress,
  });
  // Keyed by the song, so a new one starts its ring from empty instead of gliding back from full.
  const hover = card.anchor && <NowPlayingCard song={song} anchor={card.anchor} />;
  if (variant === "vinyl")
    return (
      <>
        <Vinyl
          key={song.startsAt}
          song={song}
          fraction={elapsed / total}
          url={url}
          title={title}
          large={large}
          compact={compact}
          hoverProps={card.handlers}
        />
        {hover}
      </>
    );
  const content = (
    <>
      {/* The pill fills with green as the song goes. */}
      <span
        aria-hidden
        className={cn(
          "absolute left-0 block transition-[width] duration-1000 ease-linear",
          plain ? "bottom-0 h-0.5 rounded-full bg-[#1db954]" : "inset-y-0 bg-[#1db954]/[0.16]",
        )}
        style={{ width: `${(elapsed / total) * 100}%` }}
      />
      <span className={cn("relative shrink-0 overflow-hidden rounded-full bg-black/40", large ? "size-7" : "size-4")}>
        {song.artUrl && (
          <img
            key={song.artUrl}
            src={song.artUrl}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="size-full object-cover motion-safe:animate-[fade-in_300ms_ease-out]"
          />
        )}
      </span>
      <SocialIcon platform="spotify" className={cn("relative shrink-0 text-[#1db954]", large ? "size-4" : "size-[11px]")} />
      <span className="relative min-w-0">
        <TitleMarquee>
          <span className="font-semibold text-paper">{song.track}</span>
          {song.artist && <span className="text-mist"> · {song.artist}</span>}
        </TitleMarquee>
      </span>
      <span className="relative">
        <Equalizer />
      </span>
    </>
  );
  const pill = cn(
    "group/chip relative inline-flex items-center overflow-hidden py-0 text-left font-medium motion-safe:animate-[fade-in_250ms_ease-out]",
    plain ? "rounded-lg pb-1 transition-colors duration-150" : "rounded-full bg-raised ring-1 ring-white/[0.06]",
    large ? "h-10 max-w-[32rem] gap-2.5 pr-4 pl-1.5 text-base" : "h-6 max-w-[22rem] gap-1.5 pr-2.5 pl-1 text-2xs",
  );
  return (
    <>
      {url ? (
        <button
          type="button"
          onClick={() => void openExternal(url)}
          aria-label={t("{title}\nOpen on Spotify", { title: title })}
          {...card.handlers}
          className={cn(pill, plain ? "hover:bg-white/10 focus-visible:bg-white/10" : "transition-shadow duration-150 hover:ring-white/20")}
        >
          {content}
        </button>
      ) : (
        <span aria-label={title} {...card.handlers} className={pill}>
          {content}
        </span>
      )}
      {hover}
    </>
  );
}

/**
 * A record that spins, with its cover in the middle and a ring around it that fills as the song goes; title and artist beside it.
 * It sits in the header's row, between the stream's title and the buttons.
 */
function Vinyl({
  song,
  fraction,
  url,
  title,
  large,
  compact,
  hoverProps,
}: {
  song: NowPlayingSong;
  fraction: number;
  url: string | null;
  title: string;
  large: boolean;
  compact: boolean;
  hoverProps: ReturnType<typeof useNowPlayingCard>["handlers"];
}) {
  const content = (
    <>
      <span
        // The angle is a registered property (see --ring in index.css), so each second's step is drawn as a glide, however short the song.
        className="relative grid size-[52px] shrink-0 place-items-center rounded-full transition-[--ring] duration-1000 ease-linear"
        style={
          {
            "--ring": `${(fraction * 360).toFixed(2)}deg`,
            background: `conic-gradient(${SPOTIFY_GREEN} var(--ring), rgb(255 255 255 / 0.1) 0)`,
          } as CSSProperties
        }
      >
        <span className="absolute inset-[3px] rounded-full bg-ink" />
        <span
          data-decor-anim
          className="relative size-[42px] rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[spin_7s_linear_infinite]"
          style={{ background: "repeating-radial-gradient(circle, #151515 0 2px, #1d1d1d 2px 3px)" }}
        >
          <span className="absolute inset-[11px] overflow-hidden rounded-full bg-[#3a1d14]">
            {song.artUrl && (
              <img src={song.artUrl} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
            )}
            <span className="absolute inset-[40%] rounded-full bg-ink" />
          </span>
        </span>
      </span>
      {/* The Spotify mark in a column of its own, and the title above the artist in the next. */}
      <span className="grid min-w-0 max-w-52 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5">
        <SocialIcon platform="spotify" className="row-span-2 size-5 shrink-0 text-[#1db954]" />
        <span className="min-w-0 text-xs font-semibold text-paper">
          <TitleMarquee>{song.track}</TitleMarquee>
        </span>
        <span className="min-w-0 text-2xs text-mist">
          <TitleMarquee>{song.artist}</TitleMarquee>
        </span>
      </span>
    </>
  );
  const frame = cn(
    "group/chip flex shrink-0 items-center gap-3 pr-1.5 text-left motion-safe:animate-[fade-in_250ms_ease-out]",
    // For a screen seen from a distance the whole record is drawn bigger.
    large && (compact ? "[zoom:0.95]" : "[zoom:1.5] p-1 pr-3"),
  );
  return url ? (
    <button
      type="button"
      onClick={() => void openExternal(url)}
      aria-label={t("{title}\nOpen on Spotify", { title: title })}
      {...hoverProps}
      className={cn(
        frame,
        large
          ? "rounded-xl transition-colors hover:bg-white/10 focus-visible:bg-white/10"
          : "rounded-full transition-opacity hover:opacity-85",
      )}
    >
      {content}
    </button>
  ) : (
    <span aria-label={title} {...hoverProps} className={frame}>
      {content}
    </span>
  );
}
