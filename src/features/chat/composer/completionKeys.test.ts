import { describe, expect, it } from "vitest";
import { completionKey, listOwnsTab, type CompletionKeySettings } from "./completionKeys";
import { emptyCompletion, type Completion } from "./completion";

const list = (kind: "user" | "value", index = 0, engaged?: boolean): Completion => ({
  ...emptyCompletion({ kind, query: "", start: 0, end: 0 }),
  [kind === "user" ? "users" : "values"]: ["a", "b", "c"],
  index,
  engaged,
});
const arrows: CompletionKeySettings = { suggestionKeys: "arrows", enterSelectsSuggestion: true };
const tab: CompletionKeySettings = { suggestionKeys: "tab", enterSelectsSuggestion: true };
const press = (key: string, shiftKey = false) => ({ key, shiftKey });

describe("completionKey with the arrows", () => {
  it("moves with the arrows, around both ends", () => {
    expect(completionKey(press("ArrowDown"), list("user", 2), arrows)).toEqual({ kind: "move", index: 0 });
    expect(completionKey(press("ArrowUp"), list("user", 0), arrows)).toEqual({ kind: "move", index: 2 });
  });

  it("picks with Tab, and with Enter unless the setting is off", () => {
    expect(completionKey(press("Tab"), list("user"), arrows)).toEqual({ kind: "accept" });
    expect(completionKey(press("Enter"), list("user"), arrows)).toEqual({ kind: "accept" });
    expect(completionKey(press("Enter"), list("user"), { ...arrows, enterSelectsSuggestion: false })).toBeNull();
  });
});

describe("completionKey with Tab", () => {
  it("moves with Tab and back with Shift+Tab, and leaves the arrows alone", () => {
    expect(completionKey(press("Tab"), list("user", 0), tab)).toEqual({ kind: "move", index: 1 });
    expect(completionKey(press("Tab", true), list("user", 0), tab)).toEqual({ kind: "move", index: 2 });
    expect(completionKey(press("ArrowDown"), list("user"), tab)).toBeNull();
  });

  it("picks with Enter whatever the Enter setting says, but not with Shift+Enter", () => {
    expect(completionKey(press("Enter"), list("user"), { ...tab, enterSelectsSuggestion: false })).toEqual({ kind: "accept" });
    expect(completionKey(press("Enter", true), list("user"), tab)).toBeNull();
  });
});

describe("completionKey", () => {
  it.each([arrows, tab])("lets Enter send a command until one of the usual values was chosen (%o)", (settings) => {
    expect(completionKey(press("Enter"), list("value"), settings)).toBeNull();
    expect(completionKey(press("Enter"), list("value", 1, true), settings)).toEqual({ kind: "accept" });
  });

  it("closes with Escape and has no say over other keys or an empty list", () => {
    expect(completionKey(press("Escape"), list("user"), arrows)).toEqual({ kind: "close" });
    expect(completionKey(press("a"), list("user"), arrows)).toBeNull();
    expect(completionKey(press("Escape"), { ...list("user"), users: [] }, arrows)).toBeNull();
    expect(completionKey(press("Escape"), null, arrows)).toBeNull();
  });
});

describe("listOwnsTab", () => {
  it("leaves Tab to the command's arguments while the usual values are only offered", () => {
    expect(listOwnsTab(list("value"), "", arrows)).toBe(false);
    expect(listOwnsTab(null, "10", tab)).toBe(false);
  });

  it("gives Tab to a list of people, one in use, one narrowed by typing, or any when Tab moves", () => {
    expect(listOwnsTab(list("user"), "", arrows)).toBe(true);
    expect(listOwnsTab(list("value", 0, true), "", arrows)).toBe(true);
    expect(listOwnsTab(list("value"), "1", arrows)).toBe(true);
    expect(listOwnsTab(list("value"), "", tab)).toBe(true);
  });
});
