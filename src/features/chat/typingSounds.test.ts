import { describe, expect, it } from "vitest";
import { TYPING_SOUND_IDS, TYPING_SOUNDS, typingKeyKind } from "./typingSounds";

const key = (k: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("typing sounds", () => {
  it("has several sounds with unique ids", () => {
    expect(TYPING_SOUNDS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(TYPING_SOUND_IDS).size).toBe(TYPING_SOUNDS.length);
  });

  it("sounds for letters, space, enter and backspace only", () => {
    expect(typingKeyKind(key("a"))).toBe("letter");
    expect(typingKeyKind(key("Á"))).toBe("letter");
    expect(typingKeyKind(key(" "))).toBe("space");
    expect(typingKeyKind(key("Enter"))).toBe("enter");
    expect(typingKeyKind(key("Backspace"))).toBe("backspace");
    expect(typingKeyKind(key("ArrowLeft"))).toBeNull();
    expect(typingKeyKind(key("Shift"))).toBeNull();
    expect(typingKeyKind(key("Tab"))).toBeNull();
  });

  it("stays silent for shortcuts", () => {
    expect(typingKeyKind(key("a", { ctrlKey: true }))).toBeNull();
    expect(typingKeyKind(key("v", { metaKey: true }))).toBeNull();
    expect(typingKeyKind(key("x", { altKey: true }))).toBeNull();
  });
});
