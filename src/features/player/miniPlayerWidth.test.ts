import { expect, it } from "vitest";
import { clampMiniWidth } from "./miniPlayer";

it("keeps the mini player's width, unless the window has no room for its height", () => {
  expect(clampMiniWidth(900, 1600, Infinity)).toBe(900);
  const room = 560 - 64 - 16 - 73; // a low window with the song bar
  const width = clampMiniWidth(900, 1600, room);
  expect(Math.round((width * 9) / 16)).toBeLessThanOrEqual(room);
  expect(clampMiniWidth(400, 1600, room)).toBe(400);
  expect(clampMiniWidth(100, 1600, room)).toBe(240);
});
