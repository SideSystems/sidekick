import { describe, expect, it } from "vitest";
import { THEMES } from "../dashboard/themes";
import { paintOn } from "./LayoutGrid";
import { contrast, paint, paintBlock, paintPlace } from "./paint";
import type { Block } from "./schema";

describe("contrast", () => {
  it("is 21 for black on white and 1 for the same colour", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#336699", "#336699")).toBe(1);
  });
});

describe("paint", () => {
  it("sets nothing for what has no style", () => {
    for (const style of [undefined, {}]) expect(paint(style)).toMatchObject({ vars: {}, background: undefined, light: false });
  });

  it("writes dark on light and light on dark", () => {
    expect(paint({ bgType: "color", bg: "#f4f1ea" })).toMatchObject({ vars: { "--color-paper": "#0a0a0b" }, light: true });
    expect(paint({ bgType: "color", bg: "#141c33" })).toMatchObject({ vars: { "--color-paper": "#ffffff" }, light: false });
  });

  it("judges a gradient by its worse end", () => {
    const { vars, problem } = paint({ bgType: "gradient", bg: "#000000", bg2: "#767676" });
    expect(vars["--color-paper"]).toBe("#ffffff");
    expect(problem).toBeNull();
    expect(paint({ bgType: "gradient", bg: "#000000", bg2: "#ffffff" }).problem).toBe("text");
  });

  it("judges a see-through background by what is behind it", () => {
    const faint = { bgType: "color", bg: "#ffffff", opacity: 10 } as const;
    expect(paint(faint).vars["--color-paper"]).toBe("#ffffff");
    expect(paint(faint, ["#ffffff"]).vars["--color-paper"]).toBe("#0a0a0b");
    expect(paint({ bgType: "none" }, ["#ffffff"]).vars["--color-paper"]).toBe("#0a0a0b");
  });

  it("warns about the partner's own text that cannot be read", () => {
    expect(paint({ bgType: "color", bg: "#ffffff", text: "#dddddd" }).problem).toBe("text");
    expect(paint({ bgType: "color", bg: "#ffffff", text: "#333333" }).problem).toBeNull();
  });

  it("does not leave the theme's green on a light background", () => {
    expect(paint({ bgType: "color", bg: "#f4f1ea" }).vars["--color-signal"]).toBe("#0a0a0b");
    expect(paint({ bgType: "color", bg: "#101010" }).vars["--color-signal"]).toBeUndefined();
  });

  it("writes on the partner's accent and buttons in what can be read there", () => {
    const { vars } = paint({ accent: "#ffee00", button: "#102040" });
    expect(vars).toMatchObject({ "--color-signal": "#ffee00", "--color-signal-ink": "#0a0a0b", "--on-button": "#ffffff" });
    expect(vars["--color-paper"]).toBeUndefined();
  });

  it("has themes without a problem", () => {
    for (const { name, look } of THEMES) {
      const page = paint(look.page);
      for (const part of [page, paint(look.theme, page.under), paint(look.chat, page.under)]) expect(part.problem, name).toBeNull();
    }
    expect(THEMES).toHaveLength(6);
    expect(THEMES[0]!.look).toEqual({});
  });
});

describe("paintBlock", () => {
  const block = (more: object) => ({ id: "a", type: "text", look: "plain", x: 0, y: 0, w: 2, h: 1, text: "", ...more }) as Block;
  const theme = { bgType: "color", bg: "#f4f1ea", text: "#333333", opacity: 50, accent: "#b3401f", radius: 4 } as const;

  it("takes the look of all the blocks", () => {
    expect(paintBlock(block({}), theme)).toEqual(paint(theme));
  });

  it("with a background of its own takes only what does not belong to the theme's one", () => {
    const style = { bgType: "color", bg: "#000000" } as const;
    expect(paintBlock(block({ style }), theme)).toEqual(paint({ ...style, accent: theme.accent, radius: theme.radius }));
  });

  it("does not keep the page's accent where it cannot be seen", () => {
    const signal = (page: object, style?: object) => paintOn({}, paintPlace(page))(block({ style })).vars["--color-signal"];
    const white = { bgType: "color", bg: "#ffffff" };
    const navy = { bgType: "color", bg: "#141c33" };
    expect(signal(white, navy)).toBe("#18f07f");
    expect(signal({ ...navy, accent: "#ffee00" }, white)).toBe("#0a0a0b");
    expect(signal({ ...navy, accent: "#ffee00" }, { bgType: "color", bg: "#101010" }), "readable, so inherited").toBeUndefined();
    expect(signal(white), "no background of its own").toBeUndefined();
  });

  it("leaves a coloured card its colour unless it has a background of its own", () => {
    const card = { type: "discord", look: "button" };
    expect(paintBlock(block(card), theme).background).toBeUndefined();
    expect(paintBlock(block({ ...card, style: { bgType: "color", bg: "#000000" } }), theme).background).toBe("#000000");
  });
});
