import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { openSettings } from "@/app/ui";
import { usePartnerMe } from "./partners";
import badgeMark from "../../../assets/logo-badge.svg";

/** SideKick's mark in one colour, the text's: for a coloured ground, or as an icon among icons. */
export function MarkGlyph({ className }: { className?: string }) {
  const mask = `url("${badgeMark}") center / contain no-repeat`;
  return <span aria-hidden className={cn("block shrink-0 bg-current", className)} style={{ mask, WebkitMask: mask }} />;
}

/** The mark as the icon of a navigation link: one colour like its neighbours, and its own two while the link is pointed at. The open page's stays plain. */
export function NavMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative block", className)}>
      <MarkGlyph className="size-full transition-opacity duration-300 ease-out [a:hover:not([aria-current])_&]:opacity-0" />
      <img
        src={badgeMark}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full opacity-0 transition-opacity duration-300 ease-out [a:hover:not([aria-current])_&]:opacity-100"
      />
    </span>
  );
}

/**
 * "SideKick Partner" for approved partners, led by SideKick's own mark. `inline` (beside a name): on a quiet ground. `md` (settings):
 * the mark and the words. `sm` (the wizard's card demo): small, on the window's own ground.
 */
export function PartnerBadge({ size = "sm", className }: { size?: "sm" | "md" | "inline"; className?: string }) {
  if (size === "sm") {
    return (
      <span
        className={cn(
          "inline-flex h-[18px] shrink-0 items-center gap-1 rounded-md bg-ink px-1.5 text-[0.625rem] leading-none font-semibold text-paper",
          className,
        )}
      >
        <PartnerSeal decorative className="size-3" />
        {t("SideKick Partner")}
      </span>
    );
  }
  if (size === "inline") {
    return (
      <span
        className={cn(
          "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-md bg-white/[0.08] pr-2 pl-1.5 text-xs leading-none font-semibold whitespace-nowrap text-paper",
          className,
        )}
      >
        <PartnerSeal decorative className="size-3.5" />
        {t("SideKick Partner")}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-paper", className)}>
      <PartnerSeal decorative className="size-4" />
      {t("SideKick Partner")}
    </span>
  );
}

/** The partner mark beside a name: SideKick's own mark in its two colours; its tooltip says what it is. */
export function PartnerSeal({ className, decorative = false }: { className?: string; decorative?: boolean }) {
  const label = decorative ? "" : t("SideKick Partner");
  return <img src={badgeMark} alt={label} title={label || undefined} draggable={false} className={cn("shrink-0", className)} />;
}

/** The mark in the corner of a partner's stream card. Place it inside the card's thumbnail (relative). */
export function PartnerCardMark() {
  return (
    <span title={t("SideKick Partner")} className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-ink">
      <PartnerSeal className="size-[18px]" />
    </span>
  );
}

/** In the title bar, beside the Discord button, for a signed-in partner: the mark and "Partner", opening their partner settings. */
export function TopBarPartnerBadge() {
  const approved = usePartnerMe().data?.status === "approved";
  if (!approved) return null;
  return (
    <button
      type="button"
      onClick={() => openSettings("partner")}
      title={t("SideKick Partner")}
      className="flex h-8 shrink-0 items-center gap-2 rounded-full bg-white/[0.08] px-3 text-xs leading-none font-semibold whitespace-nowrap text-paper transition-[background-color,scale] duration-150 ease-out-quick hover:bg-white/[0.14] active:scale-[0.97]"
    >
      <PartnerSeal decorative className="size-4" />
      <span className="@max-[1000px]/bar:sr-only">{t("Partner")}</span>
    </button>
  );
}
