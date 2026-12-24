import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTyping } from "./isTyping";

class FakeElement {
  constructor(
    readonly tagName: string,
    readonly isContentEditable = false,
  ) {}
}

beforeEach(() => vi.stubGlobal("HTMLElement", FakeElement));
afterEach(() => vi.unstubAllGlobals());

const typing = (tag: string, editable = false) => isTyping(new FakeElement(tag, editable) as unknown as EventTarget);

describe("isTyping", () => {
  it("is true in fields and editable elements only", () => {
    expect(["INPUT", "TEXTAREA", "SELECT"].map((tag) => typing(tag))).toEqual([true, true, true]);
    expect(typing("DIV", true)).toBe(true);
    expect(typing("BUTTON")).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
