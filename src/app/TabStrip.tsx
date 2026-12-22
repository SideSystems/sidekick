import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Clapperboard, Compass, Heart, House, LayoutGrid, Link, PanelTop, Plus, Ticket, Volume2, X } from "lucide-react";
import { useKeptMentions } from "@/features/chat/ChatKeeper";
import { useLibrary, useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { useSettings } from "@/features/settings/settings";
import { closeTab, moveTab, newTab, switchTab, useTabs, type Tab } from "@/features/tabs/tabs";
import { keyOf } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { crumbsFor, pageUrlFor } from "./crumbs";
import { useHotkeyHint } from "./hotkeys";

const PAGE_ICONS: Record<string, typeof House> = {
  "": House,
  browse: Compass,
  category: Compass,
  following: Heart,
  multi: LayoutGrid,
  events: Ticket,
  reels: Clapperboard,
};

/** The panels, where the page's name sits in the top bar while there is only one. */
export function TabStrip() {
  const tabs = useTabs((s) => s.tabs);
  const newHint = useHotkeyHint("newPanel");
  // A click switches; only a press that moves drags.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const onDragEnd = ({ active, over }: DragEndEvent) => over && moveTab(Number(active.id), Number(over.id));
  return (
    <div
      role="tablist"
      aria-label={t("Panels")}
      className="ml-1.5 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-0.5 [scrollbar-width:none]"
    >
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[alongTheStrip]} onDragEnd={onDragEnd}>
        <SortableContext items={tabs.map((tab) => tab.id)} strategy={horizontalListSortingStrategy}>
          {tabs.map((tab) => (
            <TabItem key={tab.id} tab={tab} />
          ))}
        </SortableContext>
      </DndContext>
      <button
        type="button"
        onClick={newTab}
        aria-label={t("New panel")}
        title={t("New panel") + newHint}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-fog transition-colors duration-150 hover:bg-hover hover:text-paper"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

const alongTheStrip: Modifier = ({ transform }) => ({ ...transform, y: 0 });

/** A channel's name, picture and live state, from the follows or the channels watched lately; the slug when it is neither. */
function useChannelOf(path: string) {
  const [, first, slug] = path.split("/");
  const platform = first === "t" ? "twitch" : first === "c" ? "kick" : null;
  const key = platform && slug ? keyOf({ slug: decodeURIComponent(slug), platform }) : null;
  const follows = useAllFollows();
  const recents = useLibrary((s) => s.recents);
  const live = useLiveFollows().snapshot.streams;
  if (!key) return null;
  const identity = [...follows, ...recents].find((c) => keyOf(c) === key);
  return { key, name: identity?.name ?? decodeURIComponent(slug!), avatarUrl: identity?.avatarUrl ?? null, live: live.has(key) };
}

function TabItem({ tab }: { tab: Tab }) {
  const active = useTabs((s) => s.active === tab.id);
  const closeHint = useHotkeyHint("closePanel");
  const flash = useTabs((s) => s.flash === tab.id);
  const single = useTabs((s) => s.tabs.length < 2);
  const muted = useSettings((s) => s.muted);
  const channel = useChannelOf(tab.path);
  const crumbs = crumbsFor(tab.path.split("?")[0]!);
  const title = channel?.name ?? crumbs[crumbs.length - 1] ?? "";
  const PageIcon = PAGE_ICONS[tab.path.split("/")[1] ?? ""] ?? PanelTop;
  const mentions = useKeptMentions(channel?.key ?? null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
    transition: { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      aria-roledescription={attributes["aria-roledescription"]}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      role="tab"
      aria-selected={active}
      tabIndex={0}
      title={title}
      onClick={() => switchTab(tab.id)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), switchTab(tab.id))}
      // The middle button closes the panel, and its press must not start auto-scrolling.
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onAuxClick={(e) => e.button === 1 && closeTab(tab.id)}
      className={cn(
        "group/tab relative flex h-9 max-w-44 min-w-10 flex-1 basis-44 cursor-default items-center gap-2 rounded-lg pr-1.5 pl-2.5 text-[0.8125rem] font-medium transition-colors duration-150",
        active
          ? "bg-white/[0.075] text-paper shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] ring-1 ring-white/[0.09]"
          : "text-fog hover:bg-white/[0.04] hover:text-mist",
        flash && "motion-safe:animate-[tab-in_260ms_var(--ease-out-quick),tab-land_700ms_260ms_ease-out]",
        isDragging && "z-10 bg-raised text-paper shadow-[var(--shadow-pop)]",
      )}
    >
      {channel ? (
        <span className="relative flex shrink-0">
          {channel.avatarUrl ? (
            <img src={channel.avatarUrl} alt="" draggable={false} className="size-[18px] rounded-full object-cover" />
          ) : (
            <span className="size-[18px] rounded-full bg-raised" />
          )}
          {channel.live && <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-signal ring-2 ring-ink" />}
        </span>
      ) : (
        <PageIcon className="size-4 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {mentions > 0 && (
        <span
          aria-label={t("{mentions} mentions", { mentions })}
          className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-amber px-1 text-[0.625rem] leading-4 font-bold text-ink tabular"
        >
          @{mentions > 99 ? "99+" : mentions}
        </span>
      )}
      {active && channel?.live && !muted && <Volume2 aria-label={t("Playing")} className="size-3.5 shrink-0 text-signal" />}
      {!single && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            closeTab(tab.id);
          }}
          aria-label={t("Close panel {title}", { title })}
          title={t("Close panel") + closeHint}
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-[5px] text-fog transition-[opacity,background-color] hover:bg-white/10 hover:text-paper",
            active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100",
          )}
        >
          <X className="size-3.5" />
        </button>
      )}
      {menu && <TabMenu at={menu} tab={tab} title={title} onClose={closeMenu} />}
    </div>
  );
}

const MENU_WIDTH = 200;
const MENU_ITEM = "flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs text-mist hover:bg-hover hover:text-paper";

/** The right-click menu of a panel, at the pointer: the channel's link to copy, and closing it. */
function TabMenu({ at, tab, title, onClose }: { at: { x: number; y: number }; tab: Tab; title: string; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const url = pageUrlFor(tab.path.split("?")[0]!);
  const single = useTabs((s) => s.tabs.length < 2);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => !ref.current?.contains(event.target as Node) && onClose();
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onClose);
    ref.current?.querySelector("button")?.focus();
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const left = Math.min(at.x, window.innerWidth - MENU_WIDTH - 8);
  const pick = (action: () => void) => () => {
    onClose();
    action();
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      style={{ left, top: at.y, width: MENU_WIDTH }}
      // React events bubble out of a portal: keep them from the panel's drag and click handlers.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onAuxClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      onContextMenu={(event) => (event.preventDefault(), event.stopPropagation())}
      className="fixed z-50 rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      <p className="truncate px-2.5 pt-1 pb-0.5 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{title}</p>
      {url && (
        <button
          type="button"
          role="menuitem"
          onClick={pick(() => void navigator.clipboard.writeText(url).catch(() => undefined))}
          className={MENU_ITEM}
        >
          <Link className="size-3.5" />
          {t("Copy link")}
        </button>
      )}
      {!single && (
        <button type="button" role="menuitem" onClick={pick(() => closeTab(tab.id))} className={MENU_ITEM}>
          <X className="size-3.5" />
          {t("Close panel")}
        </button>
      )}
    </div>,
    document.body,
  );
}
