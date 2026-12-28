import { Link, useLocation } from "wouter";
import mark from "../../../assets/logo-mark.svg";
import { DiscordButton } from "@/features/updates/DiscordWelcome";
import { UpdateChip } from "@/features/updates/UpdateChip";
import { ServiceStatusChips } from "@/features/status/ServiceStatusChip";
import { TopBarPartnerBadge } from "@/features/partners/PartnerBadge";
import { SupportButton } from "@/features/supporters/SupportButton";
import { holeClip } from "@/features/player/videoHole";
import { useTabs } from "@/features/tabs/tabs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { useHotkeyHint, type HotkeyId } from "../hotkeys";
import { NAV_LINKS, useMultiLinkHint } from "../Rail";
import { Account, HistoryButtons, SearchButton, Where } from "../TopBar";
import { WindowControls } from "../WindowControls";

/**
 * The SIDEKICK theme's title bar, across the whole window: the mark, back and forward, the pages, then search and the window's buttons.
 * As the window narrows the wordmark goes first, then the search shrinks to its icon and the open page loses its name.
 */
export function SideTopBar() {
  const [location] = useLocation();
  const multiHint = useMultiLinkHint(location);
  const tabbed = useTabs((s) => s.tabs.length > 1);
  // On a page of the bar its lit button already says where you are.
  const onNavPage = NAV_LINKS.some((link) => link.href === location);
  const showWhere = tabbed || !onNavPage;
  return (
    <header ref={holeClip} className="@container/bar relative z-30 shrink-0">
      <div data-tauri-drag-region className="flex h-14 items-center gap-2 pr-3 pl-4">
        <Link href="/" aria-label={t("SideKick home")} className="flex shrink-0 items-center gap-2.5 rounded-full">
          <img src={mark} alt="" draggable={false} data-side-mark className="size-[30px]" />
          <span className="font-display text-[1.0625rem] font-bold tracking-[-0.02em] text-paper @max-[1240px]/bar:hidden">SideKick</span>
        </Link>
        <div className="flex shrink-0 items-center">
          <HistoryButtons />
        </div>
        <nav aria-label={t("Main")} className="flex shrink-0 items-center gap-0.5">
          {NAV_LINKS.map((link, index) => (
            <NavPill
              key={link.href}
              moveName={`nav-item-${index}`}
              href={link.href}
              label={t(link.label)}
              hotkey={link.hotkey}
              active={link.active(location)}
              className={link.href === "/multi" ? multiHint : undefined}
            >
              {link.icon}
            </NavPill>
          ))}
        </nav>
        <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center">
          {showWhere && <Where />}
        </div>
        <div className={cn("@container/search w-[250px] shrink-0", showWhere ? "@max-[1500px]/bar:w-9" : "@max-[1240px]/bar:w-9")}>
          <SearchButton className="rounded-full bg-graphite shadow-none ring-0 hover:bg-raised" />
        </div>
        <div className="flex h-full shrink-0 items-center gap-2">
          <ServiceStatusChips />
          <UpdateChip />
          <span className="contents @max-[1100px]/bar:hidden">
            <TopBarPartnerBadge />
            <SupportButton />
            <DiscordButton />
          </span>
          <Account />
          <WindowControls />
        </div>
      </div>
    </header>
  );
}

/**
 * One page of the bar: an icon, and its name too while it is open. Opening another page, the green ground glides over to it and the
 * icons between move aside: both are pictures of their own in the page's move (sideMotion.ts), under the names given here.
 */
function NavPill({
  moveName,
  href,
  label,
  hotkey,
  active,
  className,
  children,
}: {
  moveName: string;
  href: string;
  label: string;
  hotkey: HotkeyId;
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const hint = useHotkeyHint(hotkey);
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={label + hint}
      data-tip-side="bottom"
      data-nav-pill
      className={cn(
        "relative flex h-9 items-center rounded-full px-[9px] text-[0.8125rem] font-semibold whitespace-nowrap transition-[background-color,color,scale] duration-200 ease-out-quick active:scale-[0.97]",
        active ? "text-signal-ink" : "text-mist hover:bg-raised hover:text-paper",
        className,
      )}
    >
      <span
        aria-hidden
        data-nav-lit
        style={active ? { viewTransitionName: "nav-lit" } : undefined}
        className={cn("absolute inset-0 rounded-full bg-signal transition-opacity duration-200", !active && "opacity-0")}
      />
      <span className="relative flex items-center" style={{ viewTransitionName: moveName, viewTransitionClass: "nav-item" }}>
        <span className="shrink-0">{children}</span>
        <span
          aria-hidden
          data-nav-label
          className={cn(
            "grid transition-[grid-template-columns,opacity] duration-300 ease-(--ease-side) motion-reduce:transition-none",
            active ? "grid-cols-[1fr] opacity-100 @max-[1000px]/bar:grid-cols-[0fr]" : "grid-cols-[0fr] opacity-0",
          )}
        >
          <span className="overflow-hidden">
            <span className="pr-1.5 pl-2">{label}</span>
          </span>
        </span>
      </span>
    </Link>
  );
}
