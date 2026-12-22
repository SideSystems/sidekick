import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { openSettings } from "@/app/ui";
import { usePartnerMe } from "./partners";

/** A pixel sparkle on a 5×5 grid, in the blocky style of the SideKick wordmark. */
const SPARKLE = "M2 0h1v1h-1zM1 1h3v1h-3zM0 2h5v1h-5zM1 3h3v1h-3zM2 4h1v1h-1z";

/**
 * "SideKick Partner" for approved partners. `inline` (beside a name): the seal alone. `md` (settings): the seal and the words.
 * `sm` (the wizard's card demo): a plain accent chip.
 */
export function PartnerBadge({ size = "sm", className }: { size?: "sm" | "md" | "inline"; className?: string }) {
  if (size === "sm") {
    return (
      <span
        className={cn(
          "inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[4px] bg-signal px-1.5 text-[0.5625rem] leading-none font-black tracking-[0.06em] text-ink uppercase",
          className,
        )}
      >
        <svg viewBox="0 0 5 5" aria-hidden className="size-2" shapeRendering="crispEdges">
          <path d={SPARKLE} fill="currentColor" />
        </svg>
        {t("SideKick Partner")}
      </span>
    );
  }
  if (size === "inline") {
    return (
      <span
        className={cn(
          "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-[4px] bg-signal/[0.13] pr-2 pl-1 text-xs leading-none font-semibold whitespace-nowrap text-signal",
          className,
        )}
      >
        <PartnerSeal decorative className="size-4" />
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

/** Lucide's badge outline: the seal, like the verified mark beside a name. */
const SEAL =
  "M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z";

/** The partner mark beside a name: an accent seal with the pixel sparkle cut into it; its tooltip says what it is. */
export function PartnerSeal({ className, decorative = false }: { className?: string; decorative?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": t("SideKick Partner") })}
      className={cn("shrink-0", className)}
    >
      {!decorative && <title>{t("SideKick Partner")}</title>}
      <path d={SEAL} fill="var(--color-signal)" />
      <path d={SPARKLE} transform="translate(7 7) scale(2)" fill="var(--color-ink)" shapeRendering="crispEdges" />
    </svg>
  );
}

/** The seal in outline, for the sidebar. */
export function PartnerSealIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d={SEAL} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d={SPARKLE} transform="translate(8.25 8.25) scale(1.5)" fill="currentColor" />
    </svg>
  );
}

/**
 * The tab a partner's stream card hangs from its accent border: the label sits in the frame itself,
 * centred on the top edge. Place it inside the card's thumbnail (relative, overflow hidden).
 */
export function PartnerFrameTab() {
  return (
    <span className="absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-b-md bg-signal px-2.5 pt-[0.2rem] pb-[0.3rem] text-[0.5625rem] leading-none font-black tracking-[0.08em] whitespace-nowrap text-ink uppercase">
      <svg viewBox="0 0 5 5" aria-hidden className="size-2" shapeRendering="crispEdges">
        <path d={SPARKLE} fill="currentColor" />
      </svg>
      {t("SideKick Partner")}
    </span>
  );
}

/** In the title bar, beside the Discord button, for a signed-in partner: "SIDEKICK PARTNER", opening their partner settings. */
export function TopBarPartnerBadge() {
  const approved = usePartnerMe().data?.status === "approved";
  if (!approved) return null;
  return (
    <button
      type="button"
      onClick={() => openSettings("partner")}
      title={t("SideKick Partner")}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-signal px-2.5 text-[0.625rem] leading-none font-black tracking-[0.08em] whitespace-nowrap text-ink uppercase transition-[filter,scale] duration-150 ease-out-quick hover:brightness-110 active:scale-[0.97]"
    >
      <svg viewBox="0 0 5 5" aria-hidden className="size-2" shapeRendering="crispEdges">
        <path d={SPARKLE} fill="currentColor" />
      </svg>
      <span className="@max-[1000px]/bar:sr-only">{t("SideKick Partner")}</span>
    </button>
  );
}
