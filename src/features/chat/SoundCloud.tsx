import { memo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { SocialIcon } from "@/components/SocialIcon";
import { hasPreview, knownLink } from "@/kick/knownLink";
import type { MessagePart } from "@/kick/types";
import { cn } from "@/lib/cn";
import { linkify } from "@/lib/linkify";
import { linkPreviewQuery } from "./linkPreviewQuery";
import { playSong, useSongPlayer } from "./songPlayer";
import { t } from "@/i18n";

const MAX_CARDS = 2;
/** The SoundCloud tracks and playlists a message links (at most two). */
export function messageSongs(parts: readonly MessagePart[]): string[] {
  const found = new Set<string>();
  for (const part of parts) {
    if (part.type !== "text") continue;
    for (const piece of linkify(part.text)) {
      if (piece.kind !== "link") continue;
      const link = knownLink(piece.url);
      if (link?.platform === "soundcloud" && hasPreview(link)) found.add(piece.url);
    }
  }
  return [...found].slice(0, MAX_CARDS);
}

/** SoundCloud links in a message, as cards under its text. A click plays the song in the window's bottom bar. */
export const ChatSongs = memo(function ChatSongs({ urls }: { urls: readonly string[] }) {
  return (
    <span className="mt-1 flex flex-col gap-1.5">
      {urls.map((url) => (
        <SongCard key={url} url={url} />
      ))}
    </span>
  );
});

function SongCard({ url }: { url: string }) {
  const preview = useQuery(linkPreviewQuery(url));
  const playing = useSongPlayer((s) => s.playing && s.song?.player === preview.data?.player);
  const [artworkFailed, setArtworkFailed] = useState(false);
  if (preview.isPending) return <span className="block h-[3.75rem] w-full max-w-80 animate-pulse rounded-lg bg-raised" aria-hidden />;
  const song = preview.data;
  const player = song?.player;
  if (!song || !player) return null; // deleted or not embeddable: the link stays
  const Icon = playing ? Pause : Play;
  return (
    <button
      type="button"
      aria-pressed={playing}
      onClick={() => playSong({ url, title: song.title, by: song.by, artwork: song.artwork ?? null, player })}
      title={playing ? t("Pause: {title}", { title: song.title }) : t("Play: {title}", { title: song.title })}
      className={cn(
        "flex h-[3.75rem] w-full max-w-80 items-center gap-2.5 rounded-lg bg-raised p-1.5 text-left ring-1 transition-[box-shadow,background-color] duration-150 hover:bg-hover hover:ring-signal-line",
        playing ? "ring-signal-line" : "ring-white/[0.06]",
      )}
    >
      <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#ff5500] text-white">
        {song.artwork && !artworkFailed ? (
          <img
            src={song.artwork}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setArtworkFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <SocialIcon platform="soundcloud" className="size-6" />
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/40">
          <Icon className="size-5 fill-current text-paper" aria-hidden />
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-paper">{song.title}</span>
        {song.by && <span className="mt-0.5 block truncate text-2xs text-fog">{song.by}</span>}
      </span>
    </button>
  );
}
