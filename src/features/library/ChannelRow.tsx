import type { ReactNode } from "react";
import { PlatformMark } from "@/components/PlatformMark";
import { channelHref, keyOf } from "@/lib/channelKey";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { LivePill, ViewerCount } from "@/components/LiveSignal";
import type { LiveStream } from "@/kick/types";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { usePrefetchChannel } from "@/features/channel/prefetchChannel";
import { t } from "@/i18n";

export function ChannelRow({
  identity,
  stream,
  trailing,
}: {
  identity: ChannelIdentity;
  stream: LiveStream | undefined;
  trailing?: ReactNode;
}) {
  const prefetch = usePrefetchChannel(keyOf(identity));
  return (
    <div className="group flex items-center gap-1 rounded-lg transition-colors duration-150 hover:bg-raised">
      <Link href={channelHref(keyOf(identity))} {...prefetch} className="flex min-w-0 flex-1 items-center gap-3.5 rounded-lg px-3 py-2.5">
        <span className="relative shrink-0">
          <Avatar src={stream?.avatarUrl ?? identity.avatarUrl} name={identity.name} size={38} live={!!stream} />
          <PlatformMark platform={identity.platform} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[0.8125rem] font-semibold text-paper">{identity.name}</span>
            {stream && <LivePill />}
          </span>
          <span className="block truncate text-xs text-fog">
            {stream ? [stream.category?.name, stream.title].filter(Boolean).join(" · ") : t("Offline")}
          </span>
        </span>
        {stream && <ViewerCount viewers={stream.viewers} />}
      </Link>
      {trailing}
    </div>
  );
}
