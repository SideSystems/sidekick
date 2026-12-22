import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: async () => undefined, followPersisted: () => {}, writePersisted: async () => {} }));

const { comboOf, hotkeyPressed, isReservedHotkey, resetHotkeys, setHotkey, typesText } = await import("./hotkeys");
const { useSettings } = await import("@/features/settings/settings");

const press = (key: string, code: string, held: "ctrl" | "alt" | "shift" | "ctrl shift" | "altgr" | "" = "") => ({
  key,
  code,
  ctrlKey: held.includes("ctrl") || held === "altgr",
  altKey: held === "alt" || held === "altgr",
  shiftKey: held.includes("shift"),
  metaKey: false,
  getModifierState: (name: string) => name === "AltGraph" && held === "altgr",
});

beforeEach(() => resetHotkeys());

describe("comboOf", () => {
  it("names the keys whatever the layout types", () => {
    expect(comboOf(press("t", "KeyT"))).toBe("T");
    expect(comboOf(press("B", "KeyB", "ctrl shift"))).toBe("Ctrl+Shift+B");
    // Czech: the number row types "+", and Z and Y are swapped.
    expect(comboOf(press("+", "Digit1", "ctrl"))).toBe("Ctrl+1");
    expect(comboOf(press("z", "KeyY", "ctrl"))).toBe("Ctrl+Z");
    // Russian.
    expect(comboOf(press("е", "KeyT"))).toBe("T");
    expect(comboOf(press("+", "NumpadAdd", "ctrl"))).toBe("Ctrl+Plus");
  });

  it("has nothing for a held modifier or a character typed with AltGr", () => {
    expect(comboOf(press("Control", "ControlLeft", "ctrl"))).toBeNull();
    expect(comboOf(press("@", "KeyV", "altgr"))).toBeNull();
  });
});

describe("setHotkey", () => {
  it("moves the keys from the action that had them", () => {
    expect(hotkeyPressed(press("t", "KeyT"))).toBe("theater");
    expect(setHotkey("modDashboard", "T")).toBe("theater");
    expect(hotkeyPressed(press("t", "KeyT"))).toBe("modDashboard");
    expect(hotkeyPressed(press("m", "KeyM", "ctrl"))).toBeNull();
    expect(useSettings.getState().hotkeys).toEqual({ modDashboard: "T", theater: null });
  });

  it("forgets a change that puts the original keys back", () => {
    setHotkey("mute", null);
    expect(hotkeyPressed(press("m", "KeyM"))).toBeNull();
    setHotkey("mute", "M");
    expect(useSettings.getState().hotkeys).toEqual({});
  });
});

it("keeps the keys with a fixed meaning and knows those that type", () => {
  expect(["Escape", "Ctrl+Tab", "ArrowUp", "Space", "Ctrl+C", "Ctrl+0"].filter((keys) => !isReservedHotkey(keys))).toEqual([]);
  expect(["Alt+ArrowLeft", "F5", "Ctrl+M", "Shift+D"].filter(isReservedHotkey)).toEqual([]);
  expect(["T", "Shift+D", "F11", "Ctrl+M"].map(typesText)).toEqual([true, true, false, false]);
});
