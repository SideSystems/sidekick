import { memo, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Gamepad2 } from "lucide-react";
import { useLocation } from "wouter";
import { create } from "zustand";
import { Settings } from "@/components/animate-ui/icons/settings";
import { useSession } from "@/features/auth/session";
import { toggleBigPicture } from "@/features/bigpicture/bigPicture";
import { PendingDot } from "@/features/partners/PendingDot";
import { useHoleClip } from "@/features/player/videoHole";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { AccountMenu } from "../AccountMenu";
import { useHotkeyHint } from "../hotkeys";
import { RailChannels, SidebarPlatformFilter, useRailChannels } from "../Rail";
import { openSettings, useSettingsDialog, useUi } from "../ui";
import { foldSidePanel, sidePanelSettled, toggleSidePanel } from "./sideMotion";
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

/** The width while the panel's edge is dragged, for all that stands beside it (the mini player); saved when it is let go. */
const useDraggedWidth = create<{ width: number | null }>(() => ({ width: null }));
const setDraggedWidth = (width: number | null) => useDraggedWidth.setState({ width });

/** The panel's width now, 0 in another theme. */
export function useSidePanelWidth(): number {
  const [location] = useLocation();
  const side = useSideTheme();
  const open = useSettings((s) => s.sidePanelOpen) && sidePanelRoomy(location);
  const saved = useSettings((s) => s.sidePanelWidth);
  const chosen = useDraggedWidth((s) => s.width) ?? saved;
  const width = useWindowWidth();
  // Big Picture has no panel at all.
  const bigPicture = useUi((s) => s.bigPicture);
  return !side || bigPicture ? 0 : sidePanelWidth(open, width, chosen);
}

/**
 * The left side of the window in the SIDEKICK theme: the followed channels, and the account at their foot. Wide or narrow, the pictures
 * stay where they are, so opening a stream only slides the panel's edge over the names (index.css, `side-panel`). The width itself has
 * no CSS transition: it would lay the page out again under that move. Folding the panel animates it by hand (`foldSidePanel`).
 */
export function SidePanel() {
  const [location] = useLocation();
  const roomy = sidePanelRoomy(location);
  const open = useSettings((s) => s.sidePanelOpen) && roomy;
  const width = useSidePanelWidth();
  const ref = useRef<HTMLElement>(null);
  const attach = useHoleClip(ref);
  if (width === 0) return null;
  return (
    <>
      <aside
        ref={attach}
        aria-label={t("Channels")}
        data-side-panel
        style={{ width, viewTransitionName: "side-panel" }}
        className="peer mb-3 ml-3 flex shrink-0 flex-col overflow-hidden"
      >
        <PanelBody open={open} navRef={ref} />
      </aside>
      {roomy && <PanelGrip open={open} width={width} />}
    </>
  );
}

/** What the panel holds, apart from its width: dragging the edge must not draw every channel again on each move. */
const PanelBody = memo(function PanelBody({ open, navRef }: { open: boolean; navRef: RefObject<HTMLElement | null> }) {
  const rail = useRailChannels(open);
  return (
    <>
      {rail.showPlatformFilter && (
        <div className="pt-3">
          <SidebarPlatformFilter value={rail.activePlatform} expanded={open} inked />
        </div>
      )}
      {/* The list melts away at both ends; the padding lets the first and the last channel scroll clear of it. */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [mask-image:linear-gradient(transparent,#000_12px,#000_calc(100%-56px),transparent)] px-3 pt-3 pb-14 [scrollbar-width:none]">
        <RailChannels rail={rail} expanded={open} navRef={navRef} words className="gap-4" />
      </div>
      <SideFoot narrow={!open} />
    </>
  );
});

/** Dragged narrower than this, the panel collapses to pictures; it keeps the width it had for the next time. */
const COLLAPSE_PX = 130;
/** A press that moves less is a click. */
const CLICK_PX = 4;

/**
 * The grip on the panel's right edge, in the gap before the page: a click collapses or expands the panel, dragging sets its width. It
 * stands outside the panel, so the panel looks the same on every page, also beside a stream, where it is always narrow.
 */
function PanelGrip({ open, width }: { open: boolean; width: number }) {
  const dragged = useDraggedWidth((s) => s.width);
  // A key can open a page without the grip in the middle of a drag: that ends it.
  useEffect(() => () => setDraggedWidth(null), []);
  const from = useRef<{ x: number; width: number; moved: boolean; open: boolean } | null>(null);
  // Lit from the press until the panel stands still: the edge moves away from under the pointer, and by hover alone it would go out on the way.
  const [lit, setLit] = useState(false);
  const hint = useHotkeyHint("sidebar");
  const label = open ? t("Collapse the sidebar") : t("Expand the sidebar");
  const click = open ? t("Click to collapse the sidebar") : t("Click to expand the sidebar");
  const Chevron = open ? ChevronLeft : ChevronRight;
  const onPointerMove = (event: PointerEvent) => {
    const start = from.current;
    if (!start) return;
    const by = event.clientX - start.x;
    if (!start.moved && Math.abs(by) < CLICK_PX) return;
    start.moved = true;
    const next = start.width + by;
    const wide = next >= COLLAPSE_PX;
    const drag = () => setDraggedWidth(wide ? sidePanelWidth(true, window.innerWidth, next) : null);
    if (wide === start.open) return drag();
    start.open = wide;
    foldSidePanel(wide, drag);
  };
  const onPointerUp = () => {
    // The click that follows still has to know whether this was a drag.
    setTimeout(() => {
      from.current = null;
      void sidePanelSettled().then(() => {
        if (!from.current) setLit(false);
      });
    });
    if (dragged !== null) updateSettings({ sidePanelWidth: dragged });
    setDraggedWidth(null);
  };
  return (
    <div
      className={cn(
        "group/grip relative z-10 mb-3 w-0 shrink-0 transition-opacity duration-300 peer-hover:opacity-100 hover:opacity-100 has-focus-visible:opacity-100",
        lit ? "opacity-100" : "opacity-0",
      )}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={`${click}${hint}\n${t("Drag to resize")}`}
        data-tip-side="right"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          from.current = { x: event.clientX, width, moved: false, open };
          setLit(true);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        // After the pointer is up; the keyboard's click comes with no press before it.
        onClick={() => {
          const moved = from.current?.moved;
          from.current = null;
          if (!moved) toggleSidePanel();
        }}
        className={cn(
          "absolute inset-y-0 left-0 flex w-3 items-center justify-center",
          dragged !== null ? "cursor-grabbing" : "cursor-pointer",
        )}
      >
        <span
          className={cn(
            // A thin line until it is pointed at; then a handle with an arrow the way a click moves the edge.
            "flex shrink-0 items-center justify-center overflow-hidden rounded-full text-signal-ink transition-[width,height,background-color] duration-300 ease-out-quick group-hover/grip:h-16 group-hover/grip:w-4 group-hover/grip:bg-signal group-has-focus-visible/grip:h-16 group-has-focus-visible/grip:w-4 group-has-focus-visible/grip:bg-signal",
            lit ? "h-16 w-4 bg-signal" : "h-10 w-1 bg-white/15",
          )}
        >
          <Chevron
            aria-hidden
            strokeWidth={3}
            className={cn(
              "size-3.5 shrink-0 transition-opacity duration-200 group-hover/grip:opacity-100 group-has-focus-visible/grip:opacity-100",
              lit ? "opacity-100" : "opacity-0",
            )}
          />
        </span>
      </button>
    </div>
  );
}

const FOOT_ICON = "relative flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150";

/** The account, Big Picture and the settings. */
function SideFoot({ narrow }: { narrow: boolean }) {
  const user = useSession((s) => (s.phase === "signed_in" ? s.user : null));
  const settingsOpen = useSettingsDialog((s) => s.tab !== null);
  const bigPictureHint = useHotkeyHint("bigPicture");
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-1 px-3 pt-1 pb-2",
        // The narrow column stands at the left edge from the start of folding, not in the middle of a panel still wide.
        narrow && "w-16 flex-col",
      )}
    >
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
