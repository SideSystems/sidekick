import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { useSettings } from "@/features/settings/settings";
import { PartnerSeal } from "@/features/partners/PartnerBadge";
import { useSideKickBadgesFor, type ResolvedSideKickBadge, type SideKickBadgePlatform, type SideKickBadgeRole } from "./sidekickBadges";

/** Pixel sparkle matching SideKick's blocky identity (5×5 grid). */
const SPARKLE = "M2 0h1v1h-1zM1 1h3v1h-3zM0 2h5v1h-5zM1 3h3v1h-3zM2 4h1v1h-1z";

export function sideKickBadgeRoleName(role: SideKickBadgeRole): string {
  switch (role) {
    case "dev":
      return t("SideKick Dev");
    case "staff":
      return t("SideKick Staff");
    case "cm":
      return t("SideKick Community Manager");
    case "partner":
      return t("SideKick Partner");
  }
}

export function sideKickBadgeShortName(role: SideKickBadgeRole): string {
  switch (role) {
    case "dev":
      return "Dev";
    case "staff":
      return "Staff";
    case "cm":
      return "Community Manager";
    case "partner":
      return "Partner";
  }
}

/** Accent CSS color matching the badge's visual identity (theme-aware for Dev & Partner). */
export function sideKickBadgeAccent(role: SideKickBadgeRole): string {
  switch (role) {
    case "dev":
    case "partner":
      return "var(--color-signal)";
    case "staff":
      return "#38BDF8";
    case "cm":
      return "#F59E0B";
  }
}

export function sideKickBadgeTitle(badge: ResolvedSideKickBadge): string {
  switch (badge.role) {
    case "dev":
      return badge.customLabel ? `${t("SideKick Dev")} · ${badge.customLabel}` : t("SideKick Dev");
    case "staff":
      return badge.customLabel ? `${t("SideKick Staff")} · ${badge.customLabel}` : t("SideKick Staff");
    case "cm":
      return badge.customLabel ? `${t("SideKick Staff")} · ${badge.customLabel}` : t("SideKick Community Manager");
    case "partner":
      return t("SideKick Partner");
  }
}

export function SideKickBadgeSvg({ role, className }: { role: SideKickBadgeRole; className?: string }) {
  if (role === "partner") {
    return <PartnerSeal decorative className={className} />;
  }
  if (role === "dev") {
    // Neon SideKick square with crisp dark `</>` brackets.
    return (
      <svg viewBox="0 0 24 24" aria-hidden className={className}>
        <rect x="2" y="2" width="20" height="20" rx="5.5" fill="var(--color-signal)" />
        <path
          d="M8.5 8.5L4.8 12l3.7 3.5M15.5 8.5l3.7 3.5-3.7 3.5M13.2 7.5l-2.4 9"
          fill="none"
          stroke="var(--color-ink)"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (role === "staff") {
    // Electric sky-blue shield with SideKick pixel sparkle.
    return (
      <svg viewBox="0 0 24 24" aria-hidden className={className}>
        <path d="M12 2.2L4.2 5.4v6.2c0 5.1 3.3 9.4 7.8 10.6 4.5-1.2 7.8-5.5 7.8-10.6V5.4L12 2.2Z" fill="#38BDF8" />
        <path d={SPARKLE} transform="translate(7.5 7.2) scale(1.8)" fill="#090d11" shapeRendering="crispEdges" />
      </svg>
    );
  }
  // Community Manager (`cm`): warm gold shield-seal with dark star/sparkle.
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M12 2.2L4.2 5.4v6.2c0 5.1 3.3 9.4 7.8 10.6 4.5-1.2 7.8-5.5 7.8-10.6V5.4L12 2.2Z" fill="#F59E0B" />
      <path d="M12 6.8l1.6 3.2 3.5.5-2.55 2.5.6 3.5L12 14.8l-3.15 1.7.6-3.5-2.55-2.5 3.5-.5L12 6.8Z" fill="#090d11" />
    </svg>
  );
}

/**
 * SideKick Dev, Staff, Community Manager and Partner badges shown next to a chatter's name in chat (`inline`)
 * or inside their user card (`card`). Respects the "SideKick badges" chat setting.
 */
export function SideKickBadges({
  platform,
  userId,
  username,
  variant = "inline",
}: {
  platform: SideKickBadgePlatform;
  userId?: number | string | null;
  username?: string | null;
  variant?: "inline" | "card";
}) {
  const enabled = useSettings((s) => s.sidekickBadges);
  const badges = useSideKickBadgesFor(platform, userId, username);
  if (!enabled || badges.length === 0) return null;

  return (
    <>
      {badges.map((badge) => {
        const label = sideKickBadgeTitle(badge);
        return (
          <span
            key={badge.role}
            role="img"
            aria-label={label}
            title={label}
            data-badge
            data-sidekick-badge={badge.role}
            className={cn(
              variant === "inline"
                ? "mr-1 inline-block size-4 align-[-3px]"
                : "inline-flex size-[18px] shrink-0 items-center justify-center",
            )}
          >
            <SideKickBadgeSvg role={badge.role} className="block size-full" />
          </span>
        );
      })}
    </>
  );
}

/**
 * Compact inline role & custom-title line shown under a chatter's name in `UserCard`.
 * The primary badge determines the accent color; secondary badges appear inline without repeating "SideKick".
 */
export function SideKickCardTitle({ badges }: { badges: readonly ResolvedSideKickBadge[] }) {
  if (badges.length === 0) return null;
  const [primary, ...rest] = badges;
  if (!primary) return null;
  const accent = sideKickBadgeAccent(primary.role);

  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug">
      <span className="font-semibold" style={{ color: accent }}>
        {sideKickBadgeRoleName(primary.role)}
      </span>
      {primary.customLabel && (
        <>
          <span className="text-fog" aria-hidden>
            ·
          </span>
          <span className="font-medium text-paper/85">{primary.customLabel}</span>
        </>
      )}
      {rest.map((b) => (
        <span key={b.role} title={sideKickBadgeTitle(b)} className="inline-flex items-center gap-1 text-mist">
          <span className="text-fog" aria-hidden>
            ·
          </span>
          <SideKickBadgeSvg role={b.role} className="size-[13px] shrink-0" />
          <span className="font-medium">{sideKickBadgeShortName(b.role)}</span>
          {b.customLabel && <span className="text-fog">({b.customLabel})</span>}
        </span>
      ))}
    </div>
  );
}
