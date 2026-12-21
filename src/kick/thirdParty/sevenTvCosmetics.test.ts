import { describe, expect, it } from "vitest";
import { paintToStyle, parseBadge, rgba } from "./sevenTvCosmetics";

describe("7TV cosmetics", () => {
  it("unpacks RGBA ints", () => {
    expect(rgba(-16776961)).toBe("rgba(255, 0, 0, 1.000)"); // 0xFF0000FF as a signed int
  });

  it("turns a gradient paint into CSS, stops sorted", () => {
    const style = paintToStyle({
      id: "p",
      function: "LINEAR_GRADIENT",
      angle: 45,
      repeat: false,
      stops: [
        { at: 1, color: -16776961 },
        { at: 0, color: 255 },
      ],
      shadows: [{ x_offset: 0, y_offset: 0, radius: 2, color: 255 }],
    });
    expect(style).toEqual({
      backgroundImage: "linear-gradient(45deg, rgba(0, 0, 0, 1.000) 0.0%, rgba(255, 0, 0, 1.000) 100.0%)",
      backgroundSize: "100% 100%",
      filter: "drop-shadow(0px 0px 2px rgba(0, 0, 0, 1.000))",
    });
  });

  it("only accepts image paints and badges from 7TV's CDN", () => {
    expect(paintToStyle({ id: "p", function: "URL", image_url: "https://evil.example/x.png" })).toBeNull();
    expect(paintToStyle({ id: "p", function: "URL", image_url: "https://cdn.7tv.app/paint/x/layer/1x.webp" })?.backgroundImage).toBe(
      'url("https://cdn.7tv.app/paint/x/layer/1x.webp")',
    );
    expect(parseBadge({ id: "b", tooltip: "7TV Subscriber", host: { url: "//cdn.7tv.app/badge/b" } })).toEqual({
      url: "https://cdn.7tv.app/badge/b/1x.webp",
      tooltip: "7TV Subscriber",
    });
    expect(parseBadge({ id: "b", tooltip: "x", host: { url: "//evil.example/b" } })).toBeNull();
  });
});
