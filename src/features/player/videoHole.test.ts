import { describe, expect, it } from "vitest";
import { holeClipPath, intersect, nativeRect } from "./videoHole";

describe("video hole", () => {
  it("builds an evenodd path with a rounded hole", () => {
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 100, y: 50, w: 640, h: 360 }, 12)).toBe(
      'path(evenodd, "M0 0H1000V800H0Z M112 50H728A12 12 0 0 1 740 62V398A12 12 0 0 1 728 410H112A12 12 0 0 1 100 398V62A12 12 0 0 1 112 50Z")',
    );
  });

  it("zero-size rect yields no hole", () => {
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 100, y: 50, w: 0, h: 360 }, 12)).toBe("none");
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 100, y: 50, w: 640, h: 0 }, 12)).toBe("none");
  });

  it("cuts a square hole without a radius and clamps a radius larger than half the short side", () => {
    expect(holeClipPath({ w: 100, h: 100 }, { x: 10, y: 10, w: 20, h: 10 }, 0)).toBe('path(evenodd, "M0 0H100V100H0Z M10 10H30V20H10Z")');
    expect(holeClipPath({ w: 100, h: 100 }, { x: 10, y: 10, w: 20, h: 10 }, 50)).toBe(
      'path(evenodd, "M0 0H100V100H0Z M15 10H25A5 5 0 0 1 30 15V15A5 5 0 0 1 25 20H15A5 5 0 0 1 10 15V15A5 5 0 0 1 15 10Z")',
    );
  });

  it("draws in the coordinates of a layer that does not start at the viewport's corner", () => {
    // A layer at (200, 30): the whole viewport stays painted, the hole lands where the player is on screen.
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 300, y: 130, w: 100, h: 50 }, 0, { x: 200, y: 30 })).toBe(
      'path(evenodd, "M-200 -30H800V770H-200Z M100 100H200V150H100Z")',
    );
  });

  it("cuts the hole to the part on screen, square where a scroll container cuts it", () => {
    const column = { x: 0, y: 80, w: 1000, h: 720 };
    // Scrolled up by 30 px under a column starting at y 80: the top edge is cut (square corners), the bottom keeps its rounding.
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 100, y: 50, w: 640, h: 360 }, 12, { x: 0, y: 0 }, column)).toBe(
      'path(evenodd, "M0 0H1000V800H0Z M100 80H740V398A12 12 0 0 1 728 410H112A12 12 0 0 1 100 398Z")',
    );
    // Scrolled wholly out of the column: no hole at all.
    expect(holeClipPath({ w: 1000, h: 800 }, { x: 100, y: -400, w: 640, h: 360 }, 12, { x: 0, y: 0 }, column)).toBe("none");
  });

  it("sends the whole rect and the part on screen, scaled by the webview zoom", () => {
    const viewport = { x: 0, y: 0, w: 1000, h: 800 };
    expect(nativeRect({ x: 100, y: 50, w: 640, h: 360 }, 12, viewport, 1.25)).toEqual({
      x: 125,
      y: 62.5,
      w: 800,
      h: 450,
      radius: 15,
      visible: true,
      clip: { x: 125, y: 62.5, w: 800, h: 450 },
    });
    expect(nativeRect({ x: 100, y: 50, w: 0, h: 360 }, 12, viewport, 1).visible).toBe(false);
    // Parked off screen while the player moves between the channel page and the mini player.
    expect(nativeRect({ x: -10000, y: 0, w: 400, h: 225 }, 0, viewport, 1).visible).toBe(false);
    expect(nativeRect({ x: 0, y: 900, w: 400, h: 225 }, 0, viewport, 1).visible).toBe(false);
    // Scrolled partly under the top of the page's column (y 80): the picture keeps its size, the part above is cut off.
    const column = intersect(viewport, { x: 0, y: 80, w: 1000, h: 720 });
    expect(nativeRect({ x: 100, y: 20, w: 640, h: 360 }, 16, column, 1)).toEqual({
      x: 100,
      y: 20,
      w: 640,
      h: 360,
      radius: 16,
      visible: true,
      clip: { x: 100, y: 80, w: 640, h: 300 },
    });
    // Scrolled wholly under it: hidden.
    expect(nativeRect({ x: 100, y: -300, w: 640, h: 360 }, 16, column, 1).visible).toBe(false);
  });
});
