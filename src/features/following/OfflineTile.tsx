import type { ReactNode } from "react";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { PlatformMark } from "@/components/PlatformMark";
import { usePrefetchChannel } from "@/features/channel/prefetchChannel";
import type { ChannelIdentity } from "@/features/library/library";
import { channelHref, keyOf } from "@/lib/channelKey";
import { t } from "@/i18n";

/** An offline channel: greyed until hovered. `action`: a button over its right end. */
export function OfflineTile({
  channel,
  action,
}: {
  channel: Pick<ChannelIdentity, "slug" | "name" | "avatarUrl" | "platform">;
  action?: ReactNode;
}) {
  const prefetch = usePrefetchChannel(channel.slug);
  return (
    <li className="group relative">
      <Link
        href={channelHref(keyOf(channel))}
        {...prefetch}
        className="flex items-center gap-3 rounded-xl bg-white/[0.025] p-2.5 pr-10 ring-1 ring-white/[0.06] transition-colors duration-150 hover:bg-white/[0.05]"
      >
        <span className="shrink-0 opacity-60 grayscale transition-[opacity,filter] duration-150 group-hover:opacity-100 group-hover:grayscale-0">
          <span className="relative block">
            <Avatar src={channel.avatarUrl} name={channel.name} size={36} />
            <PlatformMark platform={channel.platform} />
          </span>
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[0.8125rem] font-semibold text-paper">{channel.name}</span>
          <span className="text-2xs text-fog">{t("Offline")}</span>
        </span>
      </Link>
      {action}
    </li>
  );
}
