import { Music2 } from "lucide-react";
import { SocialIcon } from "@/components/SocialIcon";
import { useNow } from "@/components/useNow";
import { useNowPlayingSong } from "@/features/integrations/useNowPlayingSong";
import { usePartnerDiscordId } from "@/features/partners/partners";
import { useSettings } from "@/features/settings/settings";
import type { NowPlaying } from "@/kick/thirdParty/lanyard";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Out, Sheet, Title, type BlockContext } from "./parts";

function Record({ song, className }: { song: NowPlaying | null; className?: string }) {
  return (
    <span
      data-decor-anim
      aria-hidden
      className={cn(
        "relative block shrink-0 rounded-full",
        song ? "motion-safe:animate-[spin_7s_linear_infinite]" : "opacity-60",
        className,
      )}
      style={{ background: "repeating-radial-gradient(circle, #151515 0 2px, #1d1d1d 2px 3px)" }}
    >
      <span className="absolute inset-[28%] overflow-hidden rounded-full bg-hover">
        {song?.artUrl && <img src={song.artUrl} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />}
        <span className="absolute inset-[40%] rounded-full bg-ink" />
      </span>
    </span>
  );
}

function Cover({ song, className }: { song: NowPlaying | null; className?: string }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center overflow-hidden rounded-xl bg-raised text-fog", className)}>
      {song?.artUrl ? (
        <img src={song.artUrl} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
      ) : (
        <Music2 className="size-6" />
      )}
    </span>
  );
}

function Progress({ song }: { song: NowPlaying }) {
  const played = (useNow() - song.startsAt) / (song.endsAt - song.startsAt);
  return (
    <span aria-hidden className="mt-1.5 block h-[3px] w-full overflow-hidden rounded-full bg-hover">
      <span
        className="block h-full rounded-full bg-[#1db954] transition-[width] duration-1000 ease-linear"
        style={{ width: `${Math.min(1, Math.max(0, played)) * 100}%` }}
      />
    </span>
  );
}

/** Nothing plays: the same shape stays, with the partner's words, so the block never leaves a hole. */
export function SpotifyBlock({ block, ctx }: { block: BlockOf<"spotify">; ctx: BlockContext }) {
  // Somebody who turned Spotify off does not see it here either. Only for them its place stays empty.
  const off = useSettings((s) => s.nowPlayingStyle === "off") && ctx.interactive;
  const discordId = usePartnerDiscordId(ctx.slug);
  const song = useNowPlayingSong(off ? null : discordId);
  if (off) return null;
  const idle = block.idle || t("Nothing is playing right now");
  const logo = <SocialIcon platform="spotify" className="size-4 shrink-0 text-[color-mix(in_srgb,#1ed760_65%,var(--color-paper))]" />;
  const words = (className?: string) =>
    song ? (
      <span className="block min-w-0">
        <span className={cn("block truncate font-semibold", className)}>{song.track}</span>
        <span className="block truncate text-xs text-fog">{song.artist}</span>
      </span>
    ) : (
      <span className="block text-mist">{idle}</span>
    );

  if (block.look === "record")
    return (
      <Sheet className="p-0">
        <Out
          url={song?.url ?? null}
          ctx={ctx}
          className="flex h-full w-full flex-col [align-items:var(--ax,center)] [justify-content:var(--ay,center)] gap-3 px-3.5 py-3 [text-align:var(--tx,center)]"
        >
          <Title block={block} />
          <span className="relative block h-25 w-[150px] shrink-0">
            <Record song={song} className="absolute! top-[3px] right-0 size-[94px]" />
            <Cover song={song} className="absolute top-0 left-0 size-25" />
          </span>
          <span className="max-w-full">{words("text-[0.9375rem]")}</span>
        </Out>
      </Sheet>
    );

  if (block.look === "cover")
    return (
      <Sheet className="p-0">
        {song?.artUrl && (
          <img
            src={song.artUrl}
            alt=""
            aria-hidden
            draggable={false}
            referrerPolicy="no-referrer"
            className="absolute -inset-[30%] size-[160%] max-w-none object-cover opacity-35 blur-3xl"
          />
        )}
        <Out
          url={song?.url ?? null}
          ctx={ctx}
          className="relative flex h-full w-full [align-items:var(--ay,center)] [justify-content:var(--ax,flex-start)] gap-3.5 px-3.5 py-2.5 [text-align:var(--tx,left)]"
        >
          <Cover song={song} className="size-22" />
          <span className="min-w-0 flex-[var(--fill,1)]">
            <span className="mb-1.5 [justify-content:var(--ax,flex-start)] flex items-center gap-1.5 text-xs text-mist">
              {logo}
              {block.title || (song ? t("Now playing") : "Spotify")}
            </span>
            {words("text-[1.0625rem]")}
            {song && <Progress song={song} />}
          </span>
        </Out>
      </Sheet>
    );

  return (
    <Sheet className="p-0">
      <Out
        url={song?.url ?? null}
        ctx={ctx}
        className="flex h-full w-full flex-col [justify-content:var(--ay,center)] gap-2 px-3.5 py-2.5 [text-align:var(--tx,left)]"
      >
        <Title block={block} />
        <span className="flex w-full items-center gap-3 [justify-content:var(--ax,flex-start)]">
          <Record song={song} className="size-9" />
          <span className="min-w-0 flex-[var(--fill,1)]">
            {words()}
            {song && <Progress song={song} />}
          </span>
          {logo}
        </span>
      </Out>
    </Sheet>
  );
}
