import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight } from "lucide-react";
import { SocialIcon } from "@/components/SocialIcon";
import { TitleMarquee } from "@/components/TitleMarquee";
import { useNow } from "@/components/useNow";
import type { NowPlaying as NowPlayingSong } from "@/kick/thirdParty/lanyard";
import { formatDuration } from "@/lib/format";
import { t } from "@/i18n";

const OPEN_DELAY_MS = 180;
const CARD_WIDTH = 304;
const GAP = 10;
const MARGIN = 8;

/** Bars of the sound wave; each its own length and pace, so the wave never lines up into a pattern. */
const BARS = Array.from({ length: 34 }, (_, i) => ({
  // A hill in the middle, rough at the edges: louder towards the centre, like a mix.
  height: 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / 34) * (0.7 + 0.3 * Math.abs(Math.sin(i * 2.3))),
  duration: 0.62 + ((i * 37) % 11) * 0.07,
  delay: -((i * 53) % 17) * 0.09,
}));

/** Hover and focus open the card after a short pause; leaving closes it at once. */
export function useNowPlayingCard() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = (event: PointerEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    const el = event.currentTarget;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(el), OPEN_DELAY_MS);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAnchor(null);
  };
  return { anchor, handlers: { onPointerEnter: show, onPointerLeave: hide, onFocus: show, onBlur: hide } };
}

/**
 * The song in a card under the pill or record: the cover over a blur of itself, a sound wave lit as far as the song has played, and the
 * time, ticking. It only shows; clicking the pill under it opens Spotify.
 */
export function NowPlayingCard({ song, anchor }: { song: NowPlayingSong; anchor: HTMLElement }) {
  const now = useNow();
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ top: number; left: number; side: "top" | "bottom" } | null>(null);

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const height = ref.current?.offsetHeight ?? 0;
    const left = Math.min(Math.max(MARGIN, rect.left + rect.width / 2 - CARD_WIDTH / 2), window.innerWidth - CARD_WIDTH - MARGIN);
    // Under the trigger unless the window ends first.
    const below = rect.bottom + GAP + height <= window.innerHeight - MARGIN;
    setSpot({ left, top: below ? rect.bottom + GAP : rect.top - GAP - height, side: below ? "bottom" : "top" });
  }, [anchor]);

  const total = Math.max(1, song.endsAt - song.startsAt);
  const elapsed = Math.min(total, Math.max(0, now - song.startsAt));
  const fraction = elapsed / total;

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      data-side={spot?.side ?? "bottom"}
      className="np-card pointer-events-none fixed z-[200] overflow-hidden rounded-2xl bg-[#0d0f0e]/95 shadow-[0_18px_50px_-12px_rgb(0_0_0/0.8)] ring-1 ring-white/10"
      style={{ width: CARD_WIDTH, top: spot?.top ?? -9999, left: spot?.left ?? -9999, visibility: spot ? "visible" : "hidden" }}
    >
      {/* The cover, blurred large behind everything, tints the card with the song's own colours. */}
      {song.artUrl && (
        <img
          src={song.artUrl}
          alt=""
          aria-hidden
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full scale-125 object-cover opacity-45 blur-2xl saturate-150"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/55 to-black/85" />

      <div className="relative flex flex-col gap-3.5 p-3.5">
        <div className="flex items-center gap-3.5">
          <span className="np-cover relative size-[88px] shrink-0 overflow-hidden rounded-xl bg-black/50 shadow-[0_10px_28px_-6px_rgb(29_185_84/0.45)] ring-1 ring-white/10">
            {song.artUrl ? (
              <img
                key={song.artUrl}
                src={song.artUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="size-full object-cover motion-safe:animate-[fade-in_300ms_ease-out]"
              />
            ) : (
              // No cover from Spotify: a record that turns, with a green label.
              <span
                className="absolute inset-1.5 rounded-full motion-safe:animate-[spin_6s_linear_infinite]"
                style={{ background: "repeating-radial-gradient(circle, #141414 0 2px, #202020 2px 3px)" }}
              >
                <span className="absolute inset-[34%] rounded-full bg-gradient-to-br from-[#1db954] to-[#0e6e31]" />
                <span className="absolute inset-[47%] rounded-full bg-black" />
              </span>
            )}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-[#1db954] uppercase">
              <span className="relative flex size-1.5">
                <span className="absolute inset-0 rounded-full bg-[#1db954] motion-safe:animate-ping" />
                <span className="relative size-1.5 rounded-full bg-[#1db954]" />
              </span>
              {t("Playing on Spotify")}
            </span>
            <span className="min-w-0 text-[15px] leading-tight font-bold text-white">
              <TitleMarquee auto>{song.track}</TitleMarquee>
            </span>
            <span className="mt-0.5 min-w-0 text-xs text-white/75">
              <TitleMarquee auto>{song.artist}</TitleMarquee>
            </span>
            {song.album && (
              <span className="mt-0.5 min-w-0 text-[11px] text-white/45">
                <TitleMarquee auto>{song.album}</TitleMarquee>
              </span>
            )}
          </div>
        </div>

        {/* The wave: bars already played glow green, the rest wait in grey. */}
        <div className="flex h-9 items-center justify-between" aria-hidden>
          {BARS.map((bar, i) => {
            const played = (i + 0.5) / BARS.length <= fraction;
            return (
              <span
                key={i}
                className="np-wave-bar w-[3px] rounded-full transition-colors duration-700"
                style={{
                  height: `${bar.height * 100}%`,
                  animationDuration: `${bar.duration}s`,
                  animationDelay: `${bar.delay}s`,
                  background: played ? "linear-gradient(to top, #1db954, #7dffb0)" : "rgb(255 255 255 / 0.2)",
                  boxShadow: played ? "0 0 8px rgb(29 185 84 / 0.55)" : "none",
                }}
              />
            );
          })}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="relative h-1 overflow-hidden rounded-full bg-white/15">
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#1db954] to-[#5cf08f] transition-[width] duration-1000 ease-linear"
              style={{ width: `${fraction * 100}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] font-medium text-white/60 tabular-nums">
            <span>{formatDuration(Math.floor(elapsed / 1000))}</span>
            <span>−{formatDuration(Math.max(0, Math.round((total - elapsed) / 1000)))}</span>
          </div>
        </div>

        {song.url && (
          <span className="-mt-1 flex items-center justify-center gap-1 text-[11px] font-semibold text-white/55">
            <SocialIcon platform="spotify" className="size-3 text-[#1db954]" />
            {t("Click to open on Spotify")}
            <ArrowUpRight className="size-3" />
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
}
