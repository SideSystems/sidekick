import type { ReactElement } from "react";
import { Link } from "wouter";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { sinceMonth } from "./SupporterCard";
import { SupporterHeart } from "./SupporterHeart";
import { useSupporter } from "./supporters";

/** "SideKick Supporter" beside a channel's name, like the partner's badge there; nothing for somebody who does not support now. */
export function SupporterBadge(props: { platform: "kick" | "twitch"; id: number | null; login: string | null }): ReactElement | null {
  const supporter = useSupporter(props.platform, props.id, props.login);
  const shown = useSettings((s) => s.supporterLooks);
  if (!shown || !supporter || supporter.past || !supporter.look.heart) return null;
  return (
    <Link
      href="/support"
      title={t("Supports SideKick since {month}", { month: sinceMonth(supporter.since) })}
      className="inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-md bg-white/[0.08] pr-2 pl-1.5 text-xs leading-none font-semibold whitespace-nowrap text-paper transition-[filter,scale] duration-150 ease-out-quick hover:brightness-125 active:scale-[0.97]"
    >
      <SupporterHeart tier={supporter.tier} palette={supporter.look.palette} className="size-4" />
      {t("SideKick Supporter")}
    </Link>
  );
}
