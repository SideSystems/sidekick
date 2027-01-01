import { flushSync } from "react-dom";
import { z } from "zod";
import { create } from "zustand";
import { navigate } from "wouter/use-hash-location";
import { closeMiniPlayer, keepFrontPlayer, keepPlayersWhere, setLeavingForPanel, usePlayerDock } from "@/features/player/miniPlayer";
import { usePanelSound } from "@/features/player/panelSound";
import { withViewTransition } from "@/features/multistream/viewTransition";
import { channelHref } from "@/lib/channelKey";
import { readPersisted, writePersisted } from "@/lib/persist";

/**
 * Panels, as in a browser: each remembers the page it shows, and the one in front is the app's address. A middle click (or
 * Ctrl+click) on a channel or page opens it in a new panel behind the current one. With a single panel the top bar looks as it
 * always did; the strip appears once there are two. Two or more are kept across restarts.
 *
 * shortcut: panels share one history; give each its own stack if asked.
 */
export interface Tab {
  id: number;
  path: string;
  /** The panel this one was opened from: new panels from the same one line up after each other, as in Chrome. */
  opener: number | null;
}

interface TabsState {
  tabs: Tab[];
  active: number;
  /** The panel that just opened or was asked for again, for a moment: it flashes. */
  flash: number | null;
}

let nextId = 2;
/** Set while a switch is on its way to its page. */
let switching = false;

export const useTabs = create<TabsState>(() => ({ tabs: [{ id: 1, path: currentPath(), opener: null }], active: 1, flash: null }));

// A player kept behind goes with its panel, whenever that one goes: closing the last but one takes effect only after the switch to
// the other (setTabs waits for a view transition). A channel's own mute lasts as long as a panel shows it, or the mini player.
useTabs.subscribe(({ tabs }) => {
  keepPlayersWhere((k) => tabs.some((t) => t.path === channelHref(k)));
  const { panels, muted } = usePanelSound.getState();
  const kept = muted.filter((k) => k === usePlayerDock.getState().slug || tabs.some((t) => t.path === channelHref(k)));
  if (panels !== tabs.length || kept.length !== muted.length) usePanelSound.setState({ panels: tabs.length, muted: kept });
});

const STORAGE_KEY = "panels";
/** The strip and the pages decode the path: one that cannot be decoded would break the app again at every start. */
const isDecodable = (path: string): boolean => {
  try {
    decodeURIComponent(path);
    return true;
  } catch {
    return false;
  }
};
const SavedPanelsSchema = z.object({ paths: z.array(z.string().startsWith("/").refine(isDecodable)).min(2), active: z.number().int() });

let restoring: Promise<void> | null = null;

/**
 * At start, before the first page is drawn: brings back the panels of the last run, then saves every change of them. Only for the
 * main window, as the others would save over its panels. A single panel is not kept: the app then opens at home, as it always did.
 */
export function restoreTabs(): Promise<void> {
  restoring ??= (async () => {
    const saved = await readPersisted(STORAGE_KEY, SavedPanelsSchema).catch(() => undefined);
    if (saved) {
      const tabs = saved.paths.map((path): Tab => ({ id: nextId++, path, opener: null }));
      const front = tabs[saved.active] ?? tabs[0]!;
      useTabs.setState({ tabs, active: front.id });
      if (front.path !== currentPath()) navigate(front.path, { replace: true });
    }
    let last = JSON.stringify(saved ?? null);
    useTabs.subscribe(({ tabs, active }) => {
      const at = tabs.findIndex((t) => t.id === active);
      // Between closing the front panel and bringing up the next one, none is in front.
      if (at < 0) return;
      const panels = tabs.length > 1 ? { paths: tabs.map((t) => t.path), active: at } : null;
      if (JSON.stringify(panels) === last) return;
      last = JSON.stringify(panels);
      void writePersisted(STORAGE_KEY, panels).catch(() => undefined);
    });
  })();
  return restoring;
}

function currentPath(): string {
  return window.location.hash.replace(/^#/, "") || "/";
}

/** The page behind a link the user can open in a panel: an in-app link (`#/…`) or an element marked with `data-tab-path`. */
export function tabPathOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const marked = target.closest<HTMLElement>("[data-tab-path]");
  if (marked?.dataset.tabPath) return marked.dataset.tabPath;
  const link = target.closest<HTMLAnchorElement>('a[href^="#/"]');
  return link ? link.getAttribute("href")!.slice(1) : null;
}

/** The front panel follows the address (every navigation in the app goes through it). */
export function followLocation(path: string): void {
  const { tabs, active } = useTabs.getState();
  if (tabs.find((t) => t.id === active)?.path !== path) useTabs.setState({ tabs: tabs.map((t) => (t.id === active ? { ...t, path } : t)) });
  if (!switching) return;
  switching = false;
  setLeavingForPanel(false);
  // Only the panel in front is seen. The players of channels a panel behind shows play on there; the rest stop.
  const shown = new Set(useTabs.getState().tabs.map((t) => t.path));
  const { slug, slot } = usePlayerDock.getState();
  if (slug && slot === null && !(shown.has(channelHref(slug)) && keepFrontPlayer())) closeMiniPlayer();
  keepPlayersWhere((k) => shown.has(channelHref(k)));
}

/** The strip appearing (a second panel) or going (the last but one closed) moves the search to its other place: it glides there. */
function setTabs(tabs: Tab[]): void {
  const change = () => useTabs.setState({ tabs });
  if (tabs.length > 1 === useTabs.getState().tabs.length > 1) change();
  else withViewTransition(() => flushSync(change));
}

function flash(id: number): void {
  useTabs.setState({ flash: id });
  setTimeout(() => useTabs.getState().flash === id && useTabs.setState({ flash: null }), 900);
}

/** Opens `path` in a new panel behind the current one; a page already open in a panel is not opened twice, that panel flashes. */
export function openInTab(path: string): void {
  const { tabs, active } = useTabs.getState();
  const open = tabs.find((t) => t.path === path);
  if (open) return flash(open.id);
  const tab: Tab = { id: nextId++, path, opener: active };
  const at = tabs.findIndex((t) => t.id === active);
  let insert = at + 1;
  while (insert < tabs.length && tabs[insert]!.opener === active) insert++;
  setTabs([...tabs.slice(0, insert), tab, ...tabs.slice(insert)]);
  flash(tab.id);
}

export function newTab(): void {
  const tab: Tab = { id: nextId++, path: "/", opener: null };
  setTabs([...useTabs.getState().tabs, tab]);
  switchTab(tab.id);
  flash(tab.id);
}

/** Brings a panel to the front. The stream of the one left plays on, heard unless its panel is muted. */
export function switchTab(id: number): void {
  const { tabs, active } = useTabs.getState();
  const tab = tabs.find((t) => t.id === id);
  if (!tab || id === active) return;
  useTabs.setState({ active: id });
  if (tab.path === currentPath()) return;
  switching = true;
  setLeavingForPanel(true);
  navigate(tab.path);
}

/** Closes a panel; closing the one in front brings up its right neighbour (else the left), as Chrome does. The last one stays. */
export function closeTab(id: number): void {
  const { tabs, active } = useTabs.getState();
  if (tabs.length < 2) return;
  const at = tabs.findIndex((t) => t.id === id);
  if (at < 0) return;
  const rest = tabs.filter((t) => t.id !== id).map((t) => (t.opener === id ? { ...t, opener: null } : t));
  setTabs(rest);
  if (id === active) {
    const next = rest[Math.min(at, rest.length - 1)]!;
    useTabs.setState({ active: -1 });
    switchTab(next.id);
  }
}

/** Moves a panel to where another one is (dragging in the strip). */
export function moveTab(id: number, to: number): void {
  const { tabs } = useTabs.getState();
  const from = tabs.findIndex((t) => t.id === id);
  const at = tabs.findIndex((t) => t.id === to);
  if (from < 0 || at < 0 || from === at) return;
  const moved = [...tabs];
  moved.splice(at, 0, ...moved.splice(from, 1));
  useTabs.setState({ tabs: moved });
}

/** Ctrl+Tab and Ctrl+Shift+Tab. */
export function cycleTab(direction: 1 | -1): void {
  const { tabs, active } = useTabs.getState();
  const at = tabs.findIndex((t) => t.id === active);
  switchTab(tabs[(at + direction + tabs.length) % tabs.length]!.id);
}

/**
 * Middle click or Ctrl+click on an in-app link opens it in a new panel, in capture so the link's own navigation never runs. The
 * middle button's press is stopped too: WebView2 would start auto-scrolling. Returns the cleanup.
 */
export function watchTabClicks(): () => void {
  const onDown = (event: MouseEvent) => {
    if (event.button === 1 && tabPathOf(event.target)) event.preventDefault();
  };
  const open = (event: MouseEvent) => {
    const path = tabPathOf(event.target);
    if (!path) return;
    event.preventDefault();
    event.stopPropagation();
    openInTab(path);
  };
  const onAux = (event: MouseEvent) => event.button === 1 && open(event);
  const onClick = (event: MouseEvent) => event.button === 0 && (event.ctrlKey || event.metaKey) && !event.altKey && open(event);
  document.addEventListener("mousedown", onDown, true);
  document.addEventListener("auxclick", onAux, true);
  document.addEventListener("click", onClick, true);
  return () => {
    document.removeEventListener("mousedown", onDown, true);
    document.removeEventListener("auxclick", onAux, true);
    document.removeEventListener("click", onClick, true);
  };
}
