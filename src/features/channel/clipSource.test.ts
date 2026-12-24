import { expect, it } from "vitest";
import { clipSource } from "./ClipModal";

it("plays a clip from its list's address until a fresh one was asked for", () => {
  // The end screen looks the clip up too: that must not open the player again.
  expect(clipSource("https://list", "https://looked-up", false)).toBe("https://list");
  expect(clipSource("https://list", "https://looked-up", true)).toBe("https://looked-up");
  expect(clipSource("https://list", undefined, true)).toBe("https://list");
});

it("plays one without an address from the lookup", () => {
  expect(clipSource("", undefined, false)).toBeNull();
  expect(clipSource("", "https://looked-up", false)).toBe("https://looked-up");
});
