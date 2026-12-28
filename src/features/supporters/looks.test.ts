import { describe, expect, it } from "vitest";
import looks from "../../../server/api/_looks.json";
import { DEFAULT_LOOK, knownLook, LOOKS, nameCss, PALETTES, resolveNamePaint, tierFor } from "./looks";

describe("tierFor", () => {
  it.each([
    [0, 0],
    [89, 0],
    [90, 1],
    [179, 1],
    [180, 2],
    [365, 3],
    [729, 3],
    [730, 4],
    [5000, 4],
  ])("%i days of support give heart %i", (days, tier) => {
    expect(tierFor(days)).toBe(tier);
  });
});

describe("nameCss", () => {
  const { a, b } = PALETTES.ocean;

  it("solid only sets the colour", () => {
    expect(nameCss("ocean", "solid")).toEqual({ color: b });
  });

  it("gradient shows through the letters", () => {
    expect(nameCss("ocean", "gradient")).toMatchObject({
      backgroundImage: `linear-gradient(90deg, ${a}, ${b})`,
      backgroundClip: "text",
      WebkitBackgroundClip: "text",
      color: "transparent",
    });
  });

  it("halves change colour in the middle", () => {
    expect(nameCss("ocean", "halves").backgroundImage).toBe(`linear-gradient(90deg, ${a} 50%, ${b} 50%)`);
  });
});

describe("knownLook", () => {
  it("skips a piece from a newer version and keeps the rest", () => {
    expect(knownLook({ ...DEFAULT_LOOK, palette: "from-the-future", name: "halves" })).toEqual({ ...DEFAULT_LOOK, name: "halves" });
  });

  it("takes a piece only in its own place", () => {
    expect(knownLook({ background: "wings" }).background).toBe(DEFAULT_LOOK.background);
  });

  it.each([null, undefined, 7, "x", []])("survives %j", (raw) => {
    expect(knownLook(raw)).toEqual(DEFAULT_LOOK);
  });

  it("takes only two-letter flags", () => {
    expect(knownLook({ flag: "cz" }).flag).toBe("cz");
    expect(knownLook({ flag: "../x" }).flag).toBeNull();
  });

  it("knows the same colours as the server's list", () => {
    const listed = looks.filter((l) => l.slot === "palette").map((l) => l.id.slice("palette:".length));
    expect(listed.sort()).toEqual(Object.keys(PALETTES).sort());
  });
});

describe("resolveNamePaint", () => {
  const supporter = { past: false, look: { ...DEFAULT_LOOK, name: "solid" } };
  const sevenTv = { backgroundImage: "url(paint)", backgroundSize: "cover", filter: undefined };
  const mine = { color: PALETTES.sidekick.b };

  it("prefers the SideKick look, unless the viewer prefers 7TV", () => {
    expect(resolveNamePaint({ supporter, sevenTv, preferSevenTv: false })).toEqual(mine);
    expect(resolveNamePaint({ supporter, sevenTv, preferSevenTv: true })).toMatchObject({
      backgroundImage: "url(paint)",
      color: "transparent",
    });
    expect(resolveNamePaint({ supporter, sevenTv: null, preferSevenTv: true })).toEqual(mine);
  });

  it("leaves the name alone without support, or after it ended", () => {
    expect(resolveNamePaint({ supporter: null, sevenTv: null, preferSevenTv: false })).toBeNull();
    expect(resolveNamePaint({ supporter: { ...supporter, past: true }, sevenTv: null, preferSevenTv: false })).toBeNull();
    expect(resolveNamePaint({ supporter: { ...supporter, past: true }, sevenTv, preferSevenTv: false })).toMatchObject({
      backgroundImage: "url(paint)",
    });
  });

  it("gives null for a paint it does not know", () => {
    const odd = { past: false, look: { ...DEFAULT_LOOK, name: "from-the-future" } };
    expect(resolveNamePaint({ supporter: odd, sevenTv: null, preferSevenTv: false })).toBeNull();
  });

  it("paints every name style there is", () => {
    for (const { id, slot } of LOOKS) {
      if (slot !== "name") continue;
      const look = { ...DEFAULT_LOOK, name: id.slice("name:".length) };
      expect(resolveNamePaint({ supporter: { past: false, look }, sevenTv: null, preferSevenTv: false }), id).not.toBeNull();
    }
  });

  it("wears a flag over the chosen style", () => {
    const flagged = { past: false, look: { ...DEFAULT_LOOK, flag: "cz" } };
    expect(resolveNamePaint({ supporter: flagged, sevenTv: null, preferSevenTv: false })?.backgroundImage).toContain("/flags/cz.svg");
  });
});
