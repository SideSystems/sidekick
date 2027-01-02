/** One clip, a gallery of clips, and the latest recordings. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Play } from "lucide-react";
import { useKickSession } from "@/features/auth/kickSession";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { clipQuery, useChannelVideos } from "@/features/channel/channelMediaQueries";
import { clipChannelKey, ClipModal } from "@/features/channel/ClipModal";
import { webChannelQuery } from "@/features/channel/useWebChannel";
import { getChannelClips, getChannelClipsNewest, type ChannelClip } from "@/kick/unofficial/channelMedia";
import { useNow } from "@/components/useNow";
import { channelHref } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import { formatAgo, formatViewers } from "@/lib/format";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Blank, Go, Shot } from "./live";
import { Sheet, Title, type BlockContext } from "./parts";

const STALE_MS = 5 * 60_000;

/** The channel's clips: most watched this week, or the newest. The dashboard offers them too. */
export function usePartnerClips(slug: string, sort: "week" | "newest", enabled = true) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ["partner-clips", slug, sort],
    queryFn: async () =>
      (sort === "week"
        ? await getChannelClips(slug, "view", null, "week")
        : await getChannelClipsNewest((await client.ensureQueryData(webChannelQuery(slug))).channelId, null)
      ).clips,
    staleTime: STALE_MS,
    enabled,
  });
}

const views = (clip: ChannelClip) => t("{count} views", { count: formatViewers(clip.views) });

export function ClipBlock({ block, ctx }: { block: BlockOf<"clip">; ctx: BlockContext }) {
  const [open, setOpen] = useState(false);
  const week = usePartnerClips(ctx.slug, "week", !block.clip);
  const chosen = useQuery({ ...clipQuery(block.clip ?? ""), enabled: !!block.clip });
  const asked = block.clip ? chosen : week;
  const found = block.clip ? chosen.data : week.data?.[0];
  // Only the partner's own: the id could be of any clip on Kick.
  const clip = found && (!block.clip || clipChannelKey(found) === ctx.slug.toLowerCase().replace(/_/g, "-")) ? found : undefined;
  if (!clip)
    return (
      <Sheet>
        <Title block={block} />
        <Blank loading={asked.isLoading}>{t("No clip right now")}</Blank>
      </Sheet>
    );
  const about = [!block.clip && t("Most watched this week"), views(clip)].filter(Boolean).join(" · ");
  const play = (size: string) => (
    <span aria-hidden className="absolute inset-0 grid place-items-center">
      <span
        className={cn("grid place-items-center rounded-full bg-black/60 text-white transition-transform group-hover/block:scale-110", size)}
      >
        <Play className="size-[42%] fill-current" />
      </span>
    </span>
  );
  const heading = block.title || clip.title;
  const y = block.align?.y;
  return (
    <Sheet className="p-0">
      {block.look === "row" ? (
        <Go
          ctx={ctx}
          onClick={() => setOpen(true)}
          className="flex h-full w-full [align-items:var(--ay,center)] [justify-content:var(--ax,flex-start)] gap-3 px-3 py-2 [text-align:var(--tx,left)]"
        >
          <span className="relative">
            <Shot srcs={[clip.thumbnailUrl]} className="h-11 w-[78px]" />
            {play("size-6")}
          </span>
          <span className="min-w-0 flex-[var(--fill,1)]">
            <span className="block truncate font-semibold">{heading}</span>
            <span className="block truncate text-xs text-fog">{about}</span>
          </span>
        </Go>
      ) : (
        <Go ctx={ctx} onClick={() => setOpen(true)} className="relative block h-full w-full [text-align:var(--tx,left)] text-white">
          <Shot srcs={[clip.thumbnailUrl]} className="absolute inset-0 rounded-none" />
          {/* In the middle the words go under the button instead of over it. */}
          {y !== "middle" && play("size-11")}
          <span
            className={cn(
              "absolute inset-0 flex flex-col [justify-content:var(--ay,flex-end)] px-3.5 py-3",
              y === "top"
                ? "bg-gradient-to-b from-black/85 to-transparent to-60%"
                : y === "middle"
                  ? "bg-black/50"
                  : "bg-gradient-to-t from-black/85 to-transparent to-60%",
            )}
          >
            {y === "middle" && <span className="relative mb-2 h-11 shrink-0">{play("size-11")}</span>}
            <span className="line-clamp-2 shrink-0 font-semibold">{heading}</span>
            <span className="block shrink-0 truncate text-xs text-white/75">{about}</span>
          </span>
        </Go>
      )}
      {open && <ClipModal clip={clip} slug={ctx.slug} onClose={() => setOpen(false)} />}
    </Sheet>
  );
}

const GRID = "grid flex-[var(--tall,1)] content-start grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-3";

export function GalleryBlock({ block, ctx }: { block: BlockOf<"gallery">; ctx: BlockContext }) {
  const [open, setOpen] = useState<ChannelClip | null>(null);
  const { data, isLoading } = usePartnerClips(ctx.slug, block.sort);
  const clips = data?.slice(0, block.count) ?? [];
  const slide = block.look === "slide";
  return (
    <Sheet top>
      <Title
        block={block}
        fallback={t("Clips")}
        aside={<span className="text-xs font-normal text-fog">{block.sort === "week" ? t("most watched this week") : t("newest")}</span>}
      />
      {clips.length === 0 && <Blank loading={isLoading}>{t("No clip right now")}</Blank>}
      <div
        className={
          slide
            ? "-mx-3.5 flex max-w-[calc(100%+1.75rem)] shrink-0 [align-self:var(--ax,auto)] gap-3 overflow-x-auto px-3.5 pb-1 [scrollbar-width:thin]"
            : GRID
        }
      >
        {clips.map((clip) => (
          <Go
            key={clip.id}
            ctx={ctx}
            title={clip.title}
            onClick={() => setOpen(clip)}
            className={cn("min-w-0 rounded-[11px] [text-align:var(--tx,left)]", slide && "w-44 shrink-0")}
          >
            <Shot srcs={[clip.thumbnailUrl]} seconds={clip.durationSeconds} className="aspect-video w-full" />
            <span className="mt-1.5 block truncate font-semibold">{clip.title}</span>
            <span className="block truncate text-xs text-fog">{views(clip)}</span>
          </Go>
        ))}
      </div>
      {open && <ClipModal clip={open} slug={ctx.slug} onClose={() => setOpen(null)} />}
    </Sheet>
  );
}

export function RecordingsBlock({ block, ctx }: { block: BlockOf<"recordings">; ctx: BlockContext }) {
  const now = useNow();
  const { data, isLoading } = useChannelVideos(ctx.slug);
  const videos = data?.slice(0, block.count) ?? [];
  const signedIn = useKickSession((s) => s.status === "connected");
  const me = useChannelMe(ctx.slug);
  // As on the Videos tab: undefined while it loads, so no lock flashes before a subscriber.
  const subAccess = signedIn ? me.data?.subAccess : false;
  const list = block.look === "list";
  return (
    <Sheet top>
      <Title block={block} fallback={t("Latest streams")} />
      {videos.length === 0 && <Blank loading={isLoading}>{t("No recordings right now")}</Blank>}
      <div className={list ? "flex flex-col gap-2" : GRID}>
        {videos.map((video) => (
          <Go
            key={video.id}
            ctx={ctx}
            title={video.title}
            href={video.subOnly && subAccess === false ? undefined : `${channelHref(ctx.slug)}/videos/${video.id}`}
            className={cn(
              "min-w-0 rounded-[11px] [text-align:var(--tx,left)]",
              list ? "flex items-center [justify-content:var(--ax,flex-start)] gap-3" : "block",
            )}
          >
            <Shot
              srcs={[video.thumbnailUrl, video.fallbackThumbnailUrl]}
              seconds={video.durationSeconds}
              className={cn("aspect-video", list ? "w-24" : "w-full")}
            />
            <span className={cn("block min-w-0", list ? "flex-[var(--fill,1)]" : "mt-1.5")}>
              <span className="block truncate font-semibold">{t(video.title)}</span>
              {video.startedAt && <span className="block truncate text-xs text-fog">{formatAgo(video.startedAt, now)}</span>}
              {video.subOnly && (
                <span className="flex items-center gap-1 text-2xs text-amber [justify-content:var(--ax,flex-start)]">
                  <Lock aria-hidden className="size-3 shrink-0" />
                  {t("Subscribers only")}
                </span>
              )}
            </span>
          </Go>
        ))}
      </div>
    </Sheet>
  );
}
