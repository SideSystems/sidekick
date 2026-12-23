import { useEffect, useRef, useState } from "react";
import { Gamepad2 } from "lucide-react";
import { useLocation } from "wouter";
import { Settings } from "@/components/animate-ui/icons/settings";
import { useSession } from "@/features/auth/session";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { PendingDot } from "@/features/partners/PendingDot";
import { useHoleClip } from "@/features/player/videoHole";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { AccountMenu } from "../AccountMenu";
import { useHotkeyHint } from "../hotkeys";
import { RailChannels, SidebarPlatformFilter, useRailChannels } from "../Rail";
import { openSettings, useSettingsDialog, useUi } from "../ui";
import { sidePanelRoomy, sidePanelWidth, useSideTheme } from "./sideTheme";

function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

/** The panel's width now, 0 in another theme. */
export function useSidePanelWidth(): number {
  const [location] = useLocation();
  const side = useSideTheme();
  const open = useSettings((s) => s.sidePanelOpen) && sidePanelRoomy(location);
  const width = useWindowWidth();
  // Big Picture has no panel at all.
  const bigPicture = useUi((s) => s.bigPicture);
  return !side || bigPicture ? 0 : sidePanelWidth(open, width);
}

/**
 * The left side of the window in the SIDEKICK theme: the followed channels, and the account at their foot. Wide or narrow, the pictures
 * stay where they are, so opening a stream only slides the panel's edge over the names (index.css, `side-panel`). The width itself has
 * no transition: it would lay the page out again under that move.
 */
export function SidePanel() {
  const [location] = useLocation();
  const open = useSettings((s) => s.sidePanelOpen) && sidePanelRoomy(location);
  const width = useSidePanelWidth();
  const rail = useRailChannels(open);
  const ref = useRef<HTMLElement>(null);
  const attach = useHoleClip(ref);
  if (width === 0) return null;
  return (
    <aside
      ref={attach}
      aria-label={t("Channels")}
      style={{ width, viewTransitionName: "side-panel" }}
      className="mb-3 ml-3 flex shrink-0 flex-col overflow-hidden"
    >
      {rail.showPlatformFilter && (
        <div className="pt-3">
          <SidebarPlatformFilter value={rail.activePlatform} expanded={open} inked />
        </div>
      )}
      {/* The list melts away at both ends; the padding lets the first and the last channel scroll clear of it. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto [mask-image:linear-gradient(transparent,#000_12px,#000_calc(100%-56px),transparent)] px-3 pt-3 pb-14 [scrollbar-width:none]">
        <RailChannels rail={rail} expanded={open} navRef={ref} words />
      </div>
      <SideFoot narrow={!open} />
    </aside>
  );
}

const FOOT_ICON = "relative flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150";

/** The account, Big Picture and the settings. */
function SideFoot({ narrow }: { narrow: boolean }) {
  const user = useSession((s) => (s.phase === "signed_in" ? s.user : null));
  const settingsOpen = useSettingsDialog((s) => s.tab !== null);
  const bigPictureHint = useHotkeyHint("bigPicture");
  return (
    <div className={cn("flex shrink-0 items-center gap-1 px-3 pt-1 pb-2", narrow && "flex-col")}>
      {user ? (
        // Last in the narrow column: its menu is as tall as the window allows and stands on the account's bottom edge.
        <div className={cn("min-w-0", narrow ? "order-last" : "flex-1")}>
          <AccountMenu user={user} expanded={!narrow} />
        </div>
      ) : (
        <span className="flex-1" />
      )}
      <button
        type="button"
        onClick={toggleBigPicture}
        aria-label={t("Big Picture")}
        title={t("Big Picture mode") + bigPictureHint}
        className={cn(FOOT_ICON, "text-mist hover:bg-hover hover:text-paper")}
      >
        <Gamepad2 className="size-[18px]" />
      </button>
      <button
        type="button"
        onClick={() => openSettings()}
        aria-label={t("Settings")}
        title={t("Settings")}
        className={cn(FOOT_ICON, settingsOpen ? "bg-signal-soft text-signal" : "text-mist hover:bg-hover hover:text-paper")}
      >
        <Settings animateOnHover animateOnTap className="size-[18px]" />
        <PendingDot className="absolute top-0.5 right-0.5" />
      </button>
    </div>
  );
}
