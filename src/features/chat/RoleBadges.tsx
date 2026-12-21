import { createContext, useContext } from "react";
import type { RoleBadge, RoleBadgeType } from "@/kick/types";
import { giftBadgeUrl } from "@/kick/giftBadges";
import { subscriberBadgeFor, type SubscriberBadge } from "@/kick/subscriberBadges";
import { tn } from "@/i18n";
import { t } from "@/i18n";

/** Kick's own badge artwork, taken from kick.com. */
const ICONS = import.meta.glob<string>("@/assets/badges/*.svg", { eager: true, query: "?url", import: "default" });

function iconFor(type: RoleBadgeType): string | null {
  return ICONS[`/src/assets/badges/${type}.svg`] ?? null;
}

/** The artwork of a badge by its type name (any string), or null when there is none. */
export function roleBadgeIcon(type: string): string | null {
  return ICONS[`/src/assets/badges/${type}.svg`] ?? null;
}

/** The open channel's subscriber badges, for the rows below it. */
export const SubscriberBadgesContext = createContext<readonly SubscriberBadge[]>([]);

function tooltip(badge: RoleBadge): string {
  if (badge.type === "subscriber" && badge.count) return `${badge.name} (${tn(badge.count, "{count} month", "{count} months")})`;
  if (badge.type === "sub_gifter" && badge.count) return t("{name} ({count} gifted)", { name: badge.name, count: badge.count });
  return badge.name;
}

/** Moderator, VIP, subscriber… in Kick's order, before the name. */
export function RoleBadges({ roles }: { roles: readonly RoleBadge[] }) {
  const subscriberBadges = useContext(SubscriberBadgesContext);
  if (roles.length === 0) return null;
  return roles.map((badge) => {
    const custom = badge.type === "subscriber" ? subscriberBadgeFor(badge.count ?? 1, subscriberBadges) : null;
    // A gifter's badge changes colour with how many subs they have gifted.
    const gifter = badge.type === "sub_gifter" && badge.count ? giftBadgeUrl(badge.count) : null;
    const src = custom ?? gifter ?? iconFor(badge.type);
    if (!src) return null;
    const label = tooltip(badge);
    return (
      <img
        key={badge.type}
        src={src}
        alt={label}
        title={label}
        width={16}
        height={16}
        draggable={false}
        data-badge
        className="mr-1 inline-block size-4 object-contain align-[-3px]"
      />
    );
  });
}
