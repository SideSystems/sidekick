import { expect, it } from "vitest";
import { searchIcons } from "./iconSearch";

const NAMES = ["Atom", "CaseSensitive", "Gamepad", "Gamepad2", "Heart", "HeartOff", "Mic", "Microscope"];

it("finds an icon by its English name and by a Czech word, with or without accents", () => {
  expect(searchIcons("srdce", NAMES)).toContain("Heart");
  expect(searchIcons("gamepad", NAMES)).toEqual(["Gamepad", "Gamepad2"]);
  expect(searchIcons("mikrof", NAMES)[0]).toBe("Mic");
  expect(searchIcons("Mikrofón ", NAMES)).toContain("Mic");
  expect(searchIcons("nothing like it", NAMES)).toEqual([]);
});

it("gives everything for an empty search, and the exact name first", () => {
  expect(searchIcons("", NAMES)).toEqual(NAMES);
  expect(searchIcons("heart off", NAMES)[0]).toBe("HeartOff");
  expect(searchIcons("mic", ["Atomic", "Microscope", "Mic"])).toEqual(["Mic", "Microscope", "Atomic"]);
});
