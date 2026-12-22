import { updateSettings, useSettings } from "@/features/settings/settings";

/**
 * The app's keyboard shortcuts the user can change, with their keys out of the box. A combination is written like "Ctrl+Shift+B",
 * "T" or "Alt+ArrowLeft"; the plus key is "Plus". One combination belongs to one action.
 */
export const HOTKEYS = [
  { id: "play", group: "Player", label: "Play / pause", keys: "K" },
  { id: "mute", group: "Player", label: "Mute", keys: "M" },
  { id: "fullscreen", group: "Player", label: "Fullscreen", keys: "F" },
  { id: "theater", group: "Player", label: "Theatre mode", keys: "T" },
  { id: "chatOverVideo", group: "Player", label: "Chat over video (fullscreen)", keys: "Alt+C" },
  { id: "modDashboard", group: "App", label: "Moderator dashboard", keys: "Ctrl+M" },
  { id: "search", group: "App", label: "Search", keys: "Ctrl+K" },
  { id: "messageBox", group: "App", label: "Go to the message box", keys: "Ctrl+L" },
  { id: "sidebar", group: "App", label: "Expand or collapse the sidebar", keys: "Ctrl+B" },
  { id: "immersive", group: "App", label: "Immersive mode", keys: "F11" },
  { id: "bigPicture", group: "App", label: "Big Picture mode", keys: "Ctrl+Shift+B" },
  { id: "newPanel", group: "App", label: "New panel", keys: "Ctrl+T" },
  { id: "closePanel", group: "App", label: "Close panel", keys: "Ctrl+W" },
  { id: "back", group: "App", label: "Back", keys: "Alt+ArrowLeft" },
  { id: "forward", group: "App", label: "Forward", keys: "Alt+ArrowRight" },
  { id: "home", group: "Pages", label: "Home", keys: "Ctrl+1" },
  { id: "browse", group: "Pages", label: "Browse", keys: "Ctrl+2" },
  { id: "following", group: "Pages", label: "Following", keys: "Ctrl+3" },
  { id: "multi", group: "Pages", label: "Multistream", keys: "Ctrl+4" },
  { id: "events", group: "Pages", label: "Events", keys: "Ctrl+5" },
  { id: "reels", group: "Pages", label: "Reels", keys: "Ctrl+6" },
  { id: "partners", group: "Pages", label: "SideKick Partners", keys: "Ctrl+7" },
] as const;

export type HotkeyId = (typeof HOTKEYS)[number]["id"];
/** What the user changed: another combination, or null for none. */
type Changes = Readonly<Record<string, string | null>>;

const DEFAULTS = Object.fromEntries(HOTKEYS.map(({ id, keys }) => [id, keys])) as Record<HotkeyId, string>;

export function hotkeyOf(id: HotkeyId, changes: Changes): string | null {
  const own = changes[id];
  return own === undefined ? DEFAULTS[id] : own;
}

export function useHotkey(id: HotkeyId): string | null {
  return useSettings((s) => hotkeyOf(id, s.hotkeys));
}

/** " (Ctrl+T)" to put after a button's name in its tooltip; empty when the action has no keys. */
export function useHotkeyHint(id: HotkeyId): string {
  const keys = useHotkey(id);
  return keys ? ` (${hotkeyParts(keys).join("+")})` : "";
}

const SHOWN: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Plus: "+" };

/** The keys as they are shown, one by one. */
export function hotkeyParts(keys: string): string[] {
  return keys.split("+").map((key) => SHOWN[key] ?? key);
}

/** The parts of a keyboard event (the DOM's or React's) that make a combination. */
type KeyPress = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "getModifierState">;

const NOT_KEYS = /^(Control|Shift|Alt|AltGraph|Meta|OS|CapsLock|NumLock|ScrollLock|Fn|Dead|Process|Unidentified|Compose)$/;

/**
 * The combination being pressed, or null while there is none (only Ctrl held, a character typed with AltGr). Digits go by their place,
 * as the Czech and French number rows type other characters; so do the letters of non-Latin layouts.
 */
export function comboOf(event: KeyPress): string | null {
  if (event.metaKey || event.getModifierState("AltGraph")) return null;
  const place = /^(?:Digit(\d)|Key([A-Z]))$/.exec(event.code);
  let key = event.key;
  if (place?.[1]) key = place[1];
  else if (place?.[2] && !/^[a-z]$/i.test(key)) key = place[2];
  else if (NOT_KEYS.test(key)) return null;
  else if (key === " ") key = "Space";
  else if (key === "+") key = "Plus";
  else if (key.length === 1) key = key.toUpperCase();
  return `${event.ctrlKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${event.shiftKey ? "Shift+" : ""}${key}`;
}

/** The action whose keys are being pressed. */
export function hotkeyPressed(event: KeyPress): HotkeyId | null {
  const keys = comboOf(event);
  if (keys === null) return null;
  const changes = useSettings.getState().hotkeys;
  return HOTKEYS.find(({ id }) => hotkeyOf(id, changes) === keys)?.id ?? null;
}

/** Keys that type something, so they must not act while the user writes: anything without Ctrl or Alt but the F keys. */
export function typesText(keys: string): boolean {
  return !/^(Ctrl|Alt)\+/.test(keys) && !/(^|\+)F\d+$/.test(keys);
}

/** Combinations with a fixed meaning: moving, sending and closing, the UI scale, the panels' Ctrl+Tab, editing text and the emote picker. */
export function isReservedHotkey(keys: string): boolean {
  const key = keys.slice(keys.lastIndexOf("+") + 1);
  if (/^(Escape|Enter|Tab|Backspace)$/.test(key)) return true;
  if (/^(Arrow\w+|Space|Home|End|PageUp|PageDown|Delete)$/.test(key)) return !keys.startsWith("Alt+");
  return /^(Ctrl\+(Shift\+)?(0|=|-|Plus)|Ctrl\+[ACVXYZ]|Ctrl\+Shift\+[VZ]|Alt\+E|Alt\+F4)$/.test(keys);
}

/** Gives an action new keys (null: none). They leave the action that had them, which is returned. */
export function setHotkey(id: HotkeyId, keys: string | null): HotkeyId | null {
  const changes = { ...useSettings.getState().hotkeys };
  const loser = keys === null ? undefined : HOTKEYS.find((h) => h.id !== id && hotkeyOf(h.id, changes) === keys)?.id;
  if (loser) changes[loser] = null;
  if (keys === DEFAULTS[id]) delete changes[id];
  else changes[id] = keys;
  updateSettings({ hotkeys: changes });
  return loser ?? null;
}

export function resetHotkeys(): void {
  updateSettings({ hotkeys: {} });
}
