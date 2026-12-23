import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { useSettings } from "@/features/settings/settings";
import { PartnerSeal } from "@/features/partners/PartnerBadge";
import {
  sideKickBadgeLook,
  useSideKickBadgesFor,
  type ResolvedSideKickBadge,
  type SideKickBadgeLook,
  type SideKickBadgePlatform,
} from "./sidekickBadges";

export function sideKickBadgeRoleName(role: SideKickBadgeLook): string {
  switch (role) {
    case "owner":
      return t("SideKick Owner");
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

export function sideKickBadgeShortName(role: SideKickBadgeLook): string {
  switch (role) {
    case "owner":
      return "Owner";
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

export function sideKickBadgeTitle(badge: ResolvedSideKickBadge): string {
  switch (sideKickBadgeLook(badge)) {
    case "owner":
      return t("SideKick Owner");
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

const PURPLE = "#a855ff";
const GREEN = "#18f07f";
const WHITE = "#f5f5f7";

/**
 * One family in the two colours of SideKick's mark, each a single bold glyph that still reads at 16 px: a crown (Owner), code brackets
 * (Dev), a shield (Staff), two speech bubbles (Community Manager), and for a Partner the mark itself.
 */
export function SideKickBadgeSvg({ role, className }: { role: SideKickBadgeLook; className?: string }) {
  if (role === "partner") return <PartnerSeal decorative className={className} />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {GLYPHS[role]}
    </svg>
  );
}

const GLYPHS = {
  owner: (
    <>
      <path d="M3 6.4l4.9 3.6L12 4l4.1 6L21 6.4l-1.6 9H4.6z" fill={GREEN} stroke={GREEN} strokeWidth="1.6" />
      <path d="M3 6.4l4.9 3.6L12 4l-1.4 11.4h-6z" fill={PURPLE} stroke={PURPLE} strokeWidth="1.6" />
      <path d="M4.9 20.4h14.2" stroke={WHITE} strokeWidth="3" />
    </>
  ),
  dev: (
    <>
      <path d="M7.6 6.4 2.4 12l5.2 5.6" stroke={PURPLE} strokeWidth="3.6" />
      <path d="m16.4 6.4 5.2 5.6-5.2 5.6" stroke={GREEN} strokeWidth="3.6" />
      <path d="m13.7 4.6-3.4 14.8" stroke={WHITE} strokeWidth="3" />
    </>
  ),
  staff: (
    <>
      <path d="M12 3 4.4 5.8v5.6c0 4.6 3 7.9 7.6 9.6" stroke={PURPLE} strokeWidth="3.2" />
      <path d="m12 3 7.6 2.8v5.6c0 4.6-3 7.9-7.6 9.6" stroke={GREEN} strokeWidth="3.2" />
      <path d="m9 11.9 2.3 2.3 4-4.6" stroke={WHITE} strokeWidth="2.6" />
    </>
  ),
  cm: (
    <>
      <path
        d="M12.6 3H5.4a2.6 2.6 0 0 0-2.6 2.6v5a2.6 2.6 0 0 0 1.6 2.4v3.2L7 13.8V10a3.8 3.8 0 0 1 3.8-3.8h4.4v-.6A2.6 2.6 0 0 0 12.6 3z"
        fill={PURPLE}
        stroke={PURPLE}
        strokeWidth="1.6"
      />
      <path
        d="M11.4 9h7.2a2.6 2.6 0 0 1 2.6 2.6v3.8a2.6 2.6 0 0 1-1.6 2.4v3.4L16 18h-4.6a2.6 2.6 0 0 1-2.6-2.6v-3.8A2.6 2.6 0 0 1 11.4 9z"
        fill={GREEN}
        stroke={GREEN}
        strokeWidth="1.6"
      />
    </>
  ),
};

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
            <SideKickBadgeSvg role={sideKickBadgeLook(badge)} className="block size-full" />
          </span>
        );
      })}
    </>
  );
}

/**
 * Compact inline role & custom-title line shown under a chatter's name in `UserCard`.
 * The primary badge leads; secondary badges appear inline without repeating "SideKick".
 */
export function SideKickCardTitle({ badges }: { badges: readonly ResolvedSideKickBadge[] }) {
  if (badges.length === 0) return null;
  const [primary, ...rest] = badges;
  if (!primary) return null;
  const look = sideKickBadgeLook(primary);

  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug">
      <span className="font-semibold text-signal">{sideKickBadgeRoleName(look)}</span>
      {primary.customLabel && look !== "owner" && (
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
          <SideKickBadgeSvg role={sideKickBadgeLook(b)} className="size-[13px] shrink-0" />
          <span className="font-medium">{sideKickBadgeShortName(b.role)}</span>
          {b.customLabel && <span className="text-fog">({b.customLabel})</span>}
        </span>
      ))}
    </div>
  );
}
