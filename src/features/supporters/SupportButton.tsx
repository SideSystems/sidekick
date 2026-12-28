import type { ReactElement } from "react";
import { Link, useLocation } from "wouter";
import { useSession } from "@/features/auth/session";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { useMyBoxes } from "./boxTime";
import { SupporterHeart } from "./SupporterHeart";
import { useSupporter } from "./supporters";

/** In the title bar for everybody: opens the page about supporting. A supporter gets their own heart without the word. */
export function SupportButton(): ReactElement {
  const [location] = useLocation();
  const here = location === "/support";
  const id = useSession((s) => s.user?.id ?? null);
  const mine = useSupporter("kick", id, null);
  const { earns } = useMyBoxes();
  const label = earns ? t("Your support") : t("Support SideKick");
  return (
    <Link
      href="/support"
      aria-label={label}
      title={label}
      aria-current={here ? "page" : undefined}
      className={cn(
        "flex h-8 shrink-0 items-center justify-center gap-2 rounded-full text-xs leading-none font-semibold whitespace-nowrap text-paper transition-[background-color,scale] duration-150 ease-out-quick active:scale-[0.97]",
        here ? "bg-white/[0.16]" : "bg-white/[0.08] hover:bg-white/[0.14]",
        earns ? "w-9" : "px-3 @max-[1100px]/bar:w-9 @max-[1100px]/bar:px-0",
      )}
    >
      <SupporterHeart tier={mine && !mine.past ? mine.tier : 1} palette={mine?.look.palette ?? "sidekick"} className="size-[18px]" />
      {!earns && <span className="@max-[1100px]/bar:hidden">{t("Support us")}</span>}
    </Link>
  );
}
