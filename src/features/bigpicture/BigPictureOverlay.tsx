import { ArrowLeft } from "lucide-react";
import { useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { setChannelInfo } from "@/app/ui";
import { formatViewers } from "@/lib/format";
import { useChannel } from "@/features/channel/useChannel";
import { ChannelActions } from "@/features/channel/ChannelHeader";
import { useSettings } from "@/features/settings/settings";
import { BigPictureSong } from "./BigPictureSong";
import { t } from "@/i18n";

/**
 * Over the top of the video in Big Picture, while the controls are up: whose stream this is, what it is about, how many are watching and,
 * for streamers who have connected it, the song they are listening to. The page's own header is not shown in the theatre.
 */
export function BigPictureOverlay({ slug, visible }: { slug: string; visible: boolean }) {
  const [, navigate] = useLocation();
  const { channel, identity } = useChannel(slug);
  const data = channel.data;
  const name = identity?.name ?? slug;
  // Where the streamer's song goes: floating over the picture, in this bar, or among the player's buttons (see PlayerControls).
  const place = useSettings((s) => s.bigPictureNowPlaying);
  const side = useSettings((s) => s.bigPictureNowPlayingSide);
  return (
    <>
      <div
        data-player-top
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex items-start gap-5 bg-gradient-to-b from-black/90 via-black/60 to-transparent px-8 pt-6 pb-28 [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]",
          "transition-opacity duration-200",
          visible ? "opacity-100" : "opacity-0",
        )}
      >
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? window.history.back() : navigate("/"))}
          aria-label={t("Back")}
          title={t("Back (Backspace)")}
          className={cn(
            "pointer-events-auto mt-1.5 flex size-12 shrink-0 items-center justify-center rounded-xl text-mist hover:text-paper",
            KEY_BASE,
            KEY_NEUTRAL,
          )}
        >
          <ArrowLeft className="size-5" />
        </button>
        {/* Up twice from the picture lands here; Enter opens the channel. */}
        <button
          data-player-top-land
          type="button"
          aria-label={t("{name}, open channel info", { name: name })}
          title={t("Channel info (I)")}
          onClick={() => setChannelInfo(true)}
          data-bp-round
          className="pointer-events-auto shrink-0 rounded-full"
        >
          <Avatar src={identity?.avatarUrl ?? null} name={name} size={60} live={!!data?.live} className="bp-face" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-3">
            <h2 className="truncate font-display text-3xl font-bold tracking-[-0.02em] text-paper">{name}</h2>
            {data?.live && <LivePill />}
            {data?.live && (
              <span className="font-mono text-base text-mist tabular">
                {formatViewers(data.live.viewers)} {t("watching")}
                {data.subscribers !== null && (
                  <>
                    {" "}
                    · {data.subscribers.toLocaleString()} {t("subs")}
                  </>
                )}
                {data.live.startedAt && <Uptime startedAt={data.live.startedAt} className="ml-3 text-base text-fog" />}
              </span>
            )}
          </div>
          <p className="truncate text-lg text-paper/90">
            {data?.category && <span className="font-semibold text-signal">{data.category.name} · </span>}
            {data?.title}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-3 pt-1">
          {identity && <ChannelActions slug={slug} identity={identity} />}
          {place === "top" && <BigPictureSong slug={slug} />}
        </div>
      </div>
      {/* The song the streamer is playing: above the timeline, at the right, while the controls are up; it drops into the bottom corner
          when they go, and stays. */}
      {place === "float" && (
        <div
          data-bp-skip
          className={cn(
            "absolute z-10 transition-[bottom,opacity] duration-500 ease-[var(--ease-out-quick)] [text-shadow:0_1px_8px_rgb(0_0_0/0.6)]",
            side === "right" ? "right-8" : "left-8",
            visible ? "bottom-[8.75rem]" : "bottom-8 opacity-90",
          )}
        >
          <BigPictureSong slug={slug} />
        </div>
      )}
    </>
  );
}
