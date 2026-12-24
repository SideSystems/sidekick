import { useEffect } from "react";
import { useLocation } from "wouter";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { logInfo } from "@/lib/logger";
import { setChannelInfo, useUi } from "@/app/ui";
import { leaveWindowFullscreen } from "@/features/player/fullscreen";
import { useSettings } from "@/features/settings/settings";
import { CHAT_INPUT_ID } from "@/features/chat/chatInputId";
import { pickNext, type Direction } from "./spatialNav";

/** The pages the tabs of the Big Picture bar lead to; Q and E step through them. */
export const BIG_PICTURE_TABS = [
  { href: "/", label: "Home" },
  { href: "/following", label: "Following" },
  { href: "/browse", label: "Browse" },
] as const;

/** Which tab a location belongs to (a category belongs to Browse), or -1 on a page without a tab. */
export function tabIndexOf(location: string): number {
  if (location.startsWith("/category/")) return 2;
  return BIG_PICTURE_TABS.findIndex((tab) => tab.href === location);
}

/** Whether Big Picture is on right now, for the few places that behave differently in it. */
export function bigPictureActive(): boolean {
  return "bp" in document.documentElement.dataset;
}

/** Big Picture is a window-filling layout; leaving it gives the window back unless F11 immersive still holds it. */
export async function setBigPicture(on: boolean): Promise<void> {
  if (useUi.getState().bigPicture === on) return;
  logInfo(`big picture: ${on ? "on" : "off"}`);
  useUi.setState({ bigPicture: on });
  if (on) {
    if (useSettings.getState().bigPictureFullscreen)
      await getCurrentWindow()
        .setFullscreen(true)
        .catch(() => undefined);
  } else if (!useUi.getState().immersive) await leaveWindowFullscreen();
}

/** Switches Big Picture on, asking first how (window or fullscreen) unless the answer was remembered. */
export function openBigPicture(): void {
  if (useUi.getState().bigPicture) return;
  if (useSettings.getState().bigPictureAsk) useUi.setState({ bigPictureChoice: true });
  else void setBigPicture(true);
}

export function closeBigPictureChoice(): void {
  useUi.setState({ bigPictureChoice: false });
}

export function toggleBigPicture(): void {
  if (useUi.getState().bigPicture) void setBigPicture(false);
  else if (useUi.getState().bigPictureChoice) closeBigPictureChoice();
  else openBigPicture();
}

const FOCUSABLE =
  '[data-bp-row], a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"], [role="switch"], [role="menuitem"]';
const LAYERS = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-bp-scope]';

/** Set on the root while the keyboard was the last thing used: only then is the focus ring drawn (a mouse user sees none). */
const KEYS_ATTR = "data-bp-keys";

/** Set while the pointer is hidden (the keyboard is in use); the styles hang on it. */
const IDLE_ATTR = "data-bp-idle";

function keyboardInUse(): boolean {
  return document.documentElement.hasAttribute(KEYS_ATTR);
}

const NON_TEXT_INPUTS = new Set(["range", "checkbox", "radio", "button", "submit", "reset", "file", "color", "image"]);

/** Where keys are letters going into a field: text boxes, the message box and lists, not sliders or switches. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName);
}

function isSlider(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === "range";
}

function isShown(el: HTMLElement): boolean {
  if (el.matches(":disabled") || el.closest("[inert], [aria-hidden='true'], [data-bp-skip]")) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

/** The topmost dialog, if one is open: arrows then stay inside it. */
function activeLayer(): HTMLElement | null {
  const layers = [...document.querySelectorAll<HTMLElement>(LAYERS)].filter((el) => el.getBoundingClientRect().width > 0);
  return layers[layers.length - 1] ?? null;
}

function candidates(): HTMLElement[] {
  const root: ParentNode = activeLayer() ?? document;
  const shown = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isShown);
  // A plain focusable box around other controls (a hero) gives way to them; links and buttons stay whole.
  return shown.filter(
    (el) =>
      /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ||
      el.hasAttribute("data-bp-own-arrows") ||
      !shown.some((other) => other !== el && el.contains(other)),
  );
}

/** A single-line field: Up and Down leave it, Left and Right too while it is empty (otherwise they move the caret). */
function fieldLetsGo(target: EventTarget | null, direction: Direction): boolean {
  if (!(target instanceof HTMLInputElement)) return false;
  if (direction === "up" || direction === "down") return true;
  return target.value === "";
}

/** The nearest ancestor that scrolls vertically: the page, a dialog or the chat. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

interface Glide {
  target: number;
  frame: number;
}

const glides = new Map<HTMLElement, Glide>();
/** How quickly a scroll settles: the distance left shrinks by this share every 100 ms. */
const GLIDE_SETTLE_MS = 90;

function stopGlides(): void {
  for (const glide of glides.values()) cancelAnimationFrame(glide.frame);
  glides.clear();
}

/** Scrolls to `target` with an easing that settles, and takes over from a glide already running there. */
function glideTo(scroller: HTMLElement, target: number): void {
  const max = scroller.scrollHeight - scroller.clientHeight;
  const to = Math.max(0, Math.min(max, target));
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scroller.scrollTop = to;
    return;
  }
  const running = glides.get(scroller);
  if (running) {
    running.target = to;
    return;
  }
  const glide: Glide = { target: to, frame: 0 };
  glides.set(scroller, glide);
  let last = performance.now();
  const step = (now: number) => {
    const left = glide.target - scroller.scrollTop;
    if (Math.abs(left) < 0.5) {
      scroller.scrollTop = glide.target;
      glides.delete(scroller);
      return;
    }
    const share = 1 - Math.exp(-(now - last) / GLIDE_SETTLE_MS);
    last = now;
    const move = left * share;
    scroller.scrollTop += Math.abs(move) < 1 ? Math.sign(left) : move;
    glide.frame = requestAnimationFrame(step);
  };
  glide.frame = requestAnimationFrame(step);
}

/** Brings the focused thing into view: a page row is centred (as on a TV), a chat message only nudged into sight. */
function reveal(el: HTMLElement): void {
  const scroller = scrollParent(el);
  if (!scroller) return;
  const box = el.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const pad = Math.min(120, view.height * 0.15);
  const inView = box.top >= view.top + pad && box.bottom <= view.bottom - pad;
  if (inView) return;
  if (scroller.matches('[role="log"]')) {
    glideTo(
      scroller,
      box.top < view.top + pad ? scroller.scrollTop + box.top - view.top - pad : scroller.scrollTop + box.bottom - view.bottom + pad,
    );
    return;
  }
  glideTo(scroller, scroller.scrollTop + (box.top + box.height / 2) - (view.top + view.height / 2));
}

function focusIn(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  reveal(el);
}

/** The first thing to land on when nothing has focus: the top-left of the page, not the tab bar. */
function firstLanding(items: HTMLElement[]): HTMLElement | undefined {
  // A screen can name its own starting point.
  const chosen = items.find((el) => el.hasAttribute("data-bp-land"));
  if (chosen) return chosen;
  const inMain = items.filter((el) => el.closest("main"));
  const pool = inMain.length > 0 ? inMain : items;
  // Not a text field: landing in one would swallow the next keys as typing.
  const buttons = pool.filter((el) => !isTyping(el));
  if (buttons.length > 0) return pickTopLeft(buttons);
  return pickTopLeft(pool);
}

function pickTopLeft(pool: HTMLElement[]): HTMLElement | undefined {
  return [...pool].sort((x, y) => {
    const a = x.getBoundingClientRect();
    const b = y.getBoundingClientRect();
    return Math.abs(a.top - b.top) > 8 ? a.top - b.top : a.left - b.left;
  })[0];
}

/** Up and Down inside the chat walk its messages; past the newest one they reach the message box. */
function stepChatRow(row: HTMLElement, direction: Direction): boolean {
  const rows = [...(row.closest<HTMLElement>('[role="log"]')?.querySelectorAll<HTMLElement>("[data-bp-row]") ?? [])];
  const next = rows[rows.indexOf(row) + (direction === "down" ? 1 : -1)];
  if (next) {
    focusIn(next);
    return true;
  }
  const input = direction === "down" ? document.getElementById(CHAT_INPUT_ID) : null;
  if (input) {
    input.focus();
    return true;
  }
  return false;
}

/** The three places Tab hops between on a stream page: the video, its controls and the chat (landing on the newest message). */
function streamZones(): HTMLElement[] {
  const player = document.querySelector<HTMLElement>("[data-bp-own-arrows]");
  if (!player) return [];
  const controls = [...player.querySelectorAll<HTMLElement>("button")].find(isShown);
  const rows = document.querySelectorAll<HTMLElement>('[data-bp-zone="chat"] [data-bp-row]');
  const chat = rows[rows.length - 1] ?? document.getElementById(CHAT_INPUT_ID);
  return [player, controls, chat].filter((el): el is HTMLElement => el instanceof HTMLElement);
}

function zoneOf(el: Element | null, zones: HTMLElement[]): number {
  if (!el) return -1;
  if (el.closest('[data-bp-zone="chat"]')) return zones.length - 1;
  const player = zones[0];
  if (player && player.contains(el)) return el === player || zones.length < 3 ? 0 : 1;
  return -1;
}

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

function moveFocus(direction: Direction): void {
  const items = candidates();
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !items.includes(active)) {
    const first = firstLanding(items);
    if (first) focusIn(first);
    return;
  }
  const index = pickNext(
    active.getBoundingClientRect(),
    items.map((el) => el.getBoundingClientRect()),
    direction,
  );
  const next = items[index];
  if (next) focusIn(next);
}

let started = false;

/** Big Picture: the root attribute the styles hang on, the arrow-key navigation, and opening in it when the setting says so. */
export function useBigPicture(): void {
  const on = useUi((s) => s.bigPicture);
  const [location, navigate] = useLocation();

  useEffect(() => {
    if (started) return;
    started = true;
    if (useSettings.getState().bigPictureAtStart) void setBigPicture(true);
  }, []);

  // The "Fullscreen" setting, changed while Big Picture is open, takes the window in or out of fullscreen at once.
  const fullscreenWindow = useSettings((s) => s.bigPictureFullscreen);
  useEffect(() => {
    if (!on) return;
    if (fullscreenWindow)
      void getCurrentWindow()
        .setFullscreen(true)
        .catch(() => undefined);
    else if (!useUi.getState().immersive && !document.fullscreenElement) void leaveWindowFullscreen();
  }, [on, fullscreenWindow]);

  // The chat style the stylesheet and the chat panel follow.
  const chatStyle = useSettings((s) => s.bigPictureChat);
  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset.bpChat = chatStyle;
    return () => {
      delete document.documentElement.dataset.bpChat;
    };
  }, [on, chatStyle]);

  // Chat text size for Big Picture only; the normal chat keeps its own setting.
  const chatSize = useSettings((s) => s.bigPictureChatSize);
  const chatSpacing = useSettings((s) => s.bigPictureChatSpacing);
  useEffect(() => {
    if (!on) return;
    const scale = { compact: 0.66, small: 0.82, medium: 1, large: 1.25 }[chatSize];
    document.documentElement.style.setProperty("--bp-chat-scale", String(scale));
    // The message box and the buttons around it follow the text size, in gentler steps so they stay easy targets.
    const uiScale = { compact: 0.75, small: 0.88, medium: 1, large: 1.15 }[chatSize];
    document.documentElement.style.setProperty("--bp-ui-scale", String(uiScale));
    document.documentElement.dataset.bpChatSize = chatSize;
    document.documentElement.style.setProperty("--bp-chat-gap", String({ tight: 0.4, normal: 1, loose: 1.9 }[chatSpacing]));
    return () => {
      document.documentElement.style.removeProperty("--bp-chat-scale");
      document.documentElement.style.removeProperty("--bp-ui-scale");
      delete document.documentElement.dataset.bpChatSize;
      document.documentElement.style.removeProperty("--bp-chat-gap");
    };
  }, [on, chatSize, chatSpacing]);

  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset.bp = "";
    return () => {
      delete document.documentElement.dataset.bp;
    };
  }, [on]);

  // Scrolling by hand takes over from a glide.
  useEffect(() => {
    window.addEventListener("wheel", stopGlides, { passive: true });
    window.addEventListener("pointerdown", stopGlides, true);
    return () => {
      window.removeEventListener("wheel", stopGlides);
      window.removeEventListener("pointerdown", stopGlides, true);
      stopGlides();
    };
  }, []);

  // Keyboard or mouse: the focus ring follows whichever was used last.
  useEffect(() => {
    const root = document.documentElement;
    let x = -1;
    let y = -1;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Shift" || event.key === "Control" || event.key === "Alt" || event.key === "Meta") return;
      root.setAttribute(KEYS_ATTR, "");
    };
    const onPointer = (event: PointerEvent) => {
      // A pointer that only sits still while the page moves under it (or jitters) is not the mouse being used.
      if (event.type === "pointermove") {
        const moved = Math.abs(event.clientX - x) + Math.abs(event.clientY - y) > 3;
        x = event.clientX;
        y = event.clientY;
        if (!moved) return;
      }
      root.removeAttribute(KEYS_ATTR);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onPointer, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onPointer, true);
      window.removeEventListener("pointerdown", onPointer, true);
      root.removeAttribute(KEYS_ATTR);
    };
  }, []);

  // The mouse pointer goes away once the keyboard takes over (it would sit over a tile and light it up), and comes back when it moves.
  // Resting it somewhere (a preview, a button) leaves it there; the video player hides it on its own while it plays.
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    let x = -1;
    let y = -1;
    const hide = () => root.setAttribute(IDLE_ATTR, "");
    const wake = (event: Event) => {
      if (event instanceof PointerEvent && event.type === "pointermove") {
        const moved = Math.abs(event.clientX - x) + Math.abs(event.clientY - y) > 3;
        x = event.clientX;
        y = event.clientY;
        if (!moved) return;
      }
      root.removeAttribute(IDLE_ATTR);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) hide();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", wake, true);
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("wheel", wake, { capture: true, passive: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      root.removeAttribute(IDLE_ATTR);
      window.removeEventListener("pointermove", wake, true);
      window.removeEventListener("pointerdown", wake, true);
      window.removeEventListener("wheel", wake, true);
    };
  }, [on]);

  // A dialog opened from the keyboard takes the focus in, and gives it back to where it was when it closes.
  useEffect(() => {
    if (!on) return;
    let shown: HTMLElement | null = null;
    let returnTo: HTMLElement | null = null;
    let frame = 0;
    const check = () => {
      frame = 0;
      const layer = activeLayer();
      if (layer && layer !== shown) {
        if (!shown && document.activeElement instanceof HTMLElement) returnTo = document.activeElement;
        if (keyboardInUse() && !layer.contains(document.activeElement)) {
          const first = firstLanding(candidates());
          if (first) focusIn(first);
        }
      } else if (!layer && shown) {
        const active = document.activeElement;
        if (returnTo?.isConnected && (!active || active === document.body)) returnTo.focus({ preventScroll: true });
        returnTo = null;
      }
      shown = layer;
    };
    const observer = new MutationObserver((records) => {
      if (frame) return;
      // Ignore high-frequency chat row insertions inside [role="log"].
      let relevant = false;
      for (const r of records) {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        if (!el || !el.closest('[role="log"]')) {
          relevant = true;
          break;
        }
      }
      if (relevant) frame = requestAnimationFrame(check);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [on]);

  // A new page starts with nothing focused; the first arrow lands on it. Entering lands on it at once.
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => {
      if (!keyboardInUse()) return;
      const active = document.activeElement;
      if (active && active !== document.body && active.closest("main")) return;
      const first = firstLanding(candidates());
      if (first) focusIn(first);
    }, 350);
    return () => clearTimeout(timer);
  }, [on, location]);

  useEffect(() => {
    if (!on) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target;
      const owned = target instanceof HTMLElement && target.matches("[data-bp-own-arrows]");
      const direction = ARROWS[event.key];
      if (direction) {
        if ((isTyping(target) && !fieldLetsGo(target, direction)) || owned || event.shiftKey) return;
        // A slider keeps Left and Right for its value.
        if (isSlider(target) && (direction === "left" || direction === "right")) return;
        event.preventDefault();
        if ((direction === "up" || direction === "down") && target instanceof HTMLElement && target.matches("[data-bp-row]")) {
          if (stepChatRow(target, direction)) return;
        }
        moveFocus(direction);
        return;
      }
      if (event.key === "Tab" && !isTyping(target) && !activeLayer() && location.startsWith("/c/")) {
        const zones = streamZones();
        if (zones.length > 1) {
          event.preventDefault();
          const at = zoneOf(document.activeElement, zones);
          const step = event.shiftKey ? zones.length - 1 : 1;
          focusIn(zones[(Math.max(at, 0) + step) % zones.length]!);
          return;
        }
      }
      if (event.key === "Escape" && target instanceof HTMLElement && target.isContentEditable && !activeLayer()) {
        // The message box lets go (its own Esc, for a reply or suggestions, has run first and then holds back).
        const rows = document.querySelectorAll<HTMLElement>('[data-bp-zone="chat"] [data-bp-row]');
        const last = rows[rows.length - 1];
        if (last) {
          event.preventDefault();
          focusIn(last);
        }
        return;
      }
      if (event.key === "Escape" && target instanceof HTMLInputElement && !useUi.getState().paletteOpen && !activeLayer()) {
        target.blur();
        return;
      }
      if (isTyping(target)) return;
      const key = event.key.toLowerCase();
      if (key === "i" && location.startsWith("/c/") && !location.includes("/videos/") && !activeLayer()) {
        setChannelInfo(true);
        return;
      }
      if (key === "q" || key === "e") {
        const at = tabIndexOf(location);
        if (at < 0 || activeLayer()) return;
        const step = key === "e" ? 1 : BIG_PICTURE_TABS.length - 1;
        navigate(BIG_PICTURE_TABS[(at + step) % BIG_PICTURE_TABS.length]!.href);
        return;
      }
      if (key === "escape" || key === "backspace") {
        const ui = useUi.getState();
        const busy =
          ui.paletteOpen ||
          ui.theater ||
          ui.immersive ||
          document.fullscreenElement ||
          activeLayer() ||
          document.querySelector("[data-escape-layer]");
        if (busy || location === "/") return;
        event.preventDefault();
        if (window.history.length > 1) window.history.back();
        else navigate("/");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [on, location, navigate]);
}
