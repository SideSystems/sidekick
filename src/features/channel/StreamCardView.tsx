import { memo, useRef, useState } from "react";
import { PlatformMark, PlatformTriangle } from "@/components/PlatformMark";
import { SHOT_ATTR } from "@/app/side/sideMotion";
import { useSideTheme } from "@/app/side/sideTheme";
import { channelHref, keyOf, parseChannelKey, type Platform } from "@/lib/channelKey";
import { Link } from "wouter";
import { formatUptime, formatViewers } from "@/lib/format";
import type { StreamCard } from "@/kick/types";
import { Avatar } from "@/components/Avatar";
import { LivePill } from "@/components/LiveSignal";
import { Skeleton } from "@/components/Skeleton";
import { useNow } from "@/components/useNow";
import { useInView } from "@/features/emotes/inView";
import { useHoverPreview } from "@/features/bigpicture/HoverPreview";
import { usePrefetchChannel } from "@/features/channel/prefetchChannel";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";

/** Thumbnail card for a live stream: hover lifts it and lights the Kick-green edge. */
import { PartnerCardMark } from "@/features/partners/PartnerBadge";
import { useIsPartner } from "@/features/partners/partners";

export const StreamCardView = memo(function StreamCardView({ stream }: { stream: StreamCard }) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const key = keyOf(stream as { slug: string; platform?: Platform });
  const kick = parseChannelKey(key).platform === "kick";
  const partner = useIsPartner(stream.slug) && kick;
  const side = useSideTheme();
  // Big Picture's hover preview plays Kick streams only.
  const { bind, preview } = useHoverPreview(stream.slug);
  // Only the pointer: the focus already belongs to the preview in `bind`.
  const { onPointerEnter, onPointerLeave } = usePrefetchChannel(key);
  return (
    <Link
      href={channelHref(keyOf(stream))}
      {...(kick ? bind : {})}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className="group flex flex-col gap-3 rounded-xl bp-card outline-offset-4"
    >
      <div
        {...{ [SHOT_ATTR]: key }}
        className={cn(
          "bp-thumb relative aspect-video overflow-hidden rounded-xl bg-raised transition-[transform,translate,scale,box-shadow] duration-150 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)]",
          // A partner's card wears the accent all the way round.
          side ? "group-hover:translate-y-0 group-hover:shadow-none" : null,
          partner ? "shadow-[0_0_18px_-6px_var(--color-signal)] ring-2 ring-signal" : "ring-1 ring-white/[0.05]",
        )}
      >
        {stream.thumbnailUrl && !thumbFailed ? (
          <img
            src={stream.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setThumbFailed(true)}
            className="size-full object-cover transition-transform duration-300 ease-out-quick group-hover:scale-[1.03]"
          />
        ) : (
          <div className="size-full bg-gradient-to-br from-raised to-ink" />
        )}
        {kick && preview}
        {partner && <PartnerCardMark />}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          {!side && <LivePill />}
          {stream.mature && (
            <span className="rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-mist">18+</span>
          )}
        </div>
        {side ? (
          <span
            title={`${t("LIVE")} · ${formatViewers(stream.viewers)} ${stream.viewers === 1 ? t("viewer") : t("viewers")}`}
            className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-[#0e0c13] py-1 pr-2.5 pl-2 text-xs leading-none font-semibold tabular text-paper"
          >
            <PlatformTriangle twitch={!kick} className="size-3" />
            {formatViewers(stream.viewers)}
          </span>
        ) : (
          <span className="absolute bottom-2.5 left-2.5 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-2xs font-medium tabular text-paper">
            {formatViewers(stream.viewers)} {stream.viewers === 1 ? t("viewer") : t("viewers")}
          </span>
        )}
        {stream.startedAt && <CardUptime startedAt={stream.startedAt} />}
      </div>
      <div className="flex gap-3">
        <span className="relative shrink-0">
          <Avatar src={stream.avatarUrl} name={stream.username} size={36} />
          {!side && <PlatformMark platform={parseChannelKey(key).platform} />}
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[0.8125rem] leading-snug font-semibold text-paper transition-colors duration-150 bp-title group-hover:text-signal"
            title={stream.title}
          >
            {stream.title || stream.username}
          </p>
          <p className="truncate text-xs text-mist">{stream.username}</p>
          {stream.category && <p className="truncate text-xs text-fog">{stream.category.name}</p>}
        </div>
      </div>
    </Link>
  );
});

export function StreamCardSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <Skeleton className="aspect-video w-full rounded-xl" />
      <div className="flex gap-3">
        <Skeleton className="size-9 rounded-full" />
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-4/5" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      </div>
    </div>
  );
}

function CardUptime({ startedAt }: { startedAt: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useInView(ref, false);
  return (
    <span
      ref={ref}
      className="absolute right-2.5 bottom-2.5 rounded-[4px] bg-black/70 px-1.5 py-0.5 font-mono text-2xs tabular text-mist empty:hidden"
    >
      {visible ? <CardUptimeText startedAt={startedAt} /> : formatUptime(startedAt, Date.now())}
    </span>
  );
}

function CardUptimeText({ startedAt }: { startedAt: string }) {
  const now = useNow();
  return <>{formatUptime(startedAt, now)}</>;
}
