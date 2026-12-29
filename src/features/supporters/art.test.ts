import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ART, FLAGS, LOOPS } from "./art";
import { LOOKS } from "./looks";

const SIMPLE = [
  "none",
  "own",
  "gradient",
  "ring",
  "dial",
  "folded",
  "orbits",
  "wings",
  "halftone",
  "bars",
  "contours",
  "echo",
  "guilloche",
];
const pieces = (slot: string) => LOOKS.filter((l) => l.slot === slot).map((l) => l.id.slice(slot.length + 1));
const drawn = (slot: string) => pieces(slot).filter((id) => !SIMPLE.includes(id));

describe("the pictures of looks", () => {
  it("has a file for every frame, ornament and loop", () => {
    for (const id of drawn("frame")) expect(ART[id], id).toContain("frame");
    for (const id of drawn("ornament")) expect(ART[id], id).toContain("ornament-back");
    for (const id of drawn("background")) expect(LOOPS[id], id).toBeDefined();
    for (const [set, parts] of Object.entries(ART))
      for (const part of parts) expect(existsSync(`public/looks/${set}-${part}.svg`), `${set}-${part}`).toBe(true);
    for (const file of Object.values(LOOPS))
      for (const type of ["mp4", "webp"]) expect(existsSync(`public/looks/${file}.${type}`), `${file}.${type}`).toBe(true);
  });

  it("has a file for every flag", () => {
    expect(FLAGS.length).toBeGreaterThan(240);
    for (const code of FLAGS) expect(existsSync(`public/flags/${code}.svg`), code).toBe(true);
  });
});
