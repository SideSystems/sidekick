import { expect, it } from "vitest";
import { DEFAULT_LOOK, LOOKS, lookNameCss, PALETTES, type PaletteId, type Tier } from "./looks";
import { heartUrl } from "./SupporterHeart";

const TIERS: readonly Tier[] = [0, 1, 2, 3, 4];
const palettes = Object.keys(PALETTES) as PaletteId[];
const styles = LOOKS.filter((look) => look.slot === "name").map((look) => look.id.replace("name:", ""));
const perPalette = <T>(make: (palette: PaletteId) => T) => Object.fromEntries(palettes.map((palette) => [palette, make(palette)]));
const nameCss = (palette: PaletteId, name: string) => lookNameCss({ ...DEFAULT_LOOK, palette, name });
/** Paints look the same in every palette, so they are listed once. */
const isPaint = (name: string) => JSON.stringify(nameCss("ocean", name)) === JSON.stringify(nameCss("lava", name));

// What `/api/supporters/design` answers. After a change of the hearts or the names: `npm test -- design -u`.
it("gives other chats the same hearts and names as this app", async () => {
  const design = {
    defaultLook: DEFAULT_LOOK,
    palettes: PALETTES,
    hearts: perPalette((palette) => TIERS.map((tier) => heartUrl(tier, palette, false))),
    pastHeart: heartUrl(0, "sidekick", true),
    names: perPalette((palette) => Object.fromEntries(styles.filter((s) => !isPaint(s)).map((s) => [s, nameCss(palette, s)]))),
    paints: Object.fromEntries(styles.filter(isPaint).map((s) => [s, nameCss("sidekick", s)])),
  };
  expect(Object.values(design.paints)).not.toContain(null);
  await expect(`${JSON.stringify(design, null, 2)}\n`).toMatchFileSnapshot("../../../server/api/_design.json");
});
