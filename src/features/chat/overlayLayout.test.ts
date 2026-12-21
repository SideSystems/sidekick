import { describe, expect, it } from "vitest";
import { heightFor, moveOverlay, placeOverlay, resizeOverlay } from "./overlayLayout";

const layout = { x: 1, y: 1, width: 340, lines: 12 };

describe("placeOverlay", () => {
  it("anchors to the bottom-right corner at x = y = 1", () => {
    const box = placeOverlay(layout, 1920, 1080);
    expect(box.width).toBe(340);
    expect(box.height).toBe(heightFor(12));
    expect(box.left + box.width).toBe(1920 - 8);
    expect(box.top + box.height).toBe(1080 - 8);
  });

  it("shrinks to fit a small window", () => {
    const box = placeOverlay({ ...layout, width: 900, lines: 40 }, 600, 400);
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(box.left + box.width).toBeLessThanOrEqual(592);
    expect(box.top + box.height).toBeLessThanOrEqual(392);
  });
});

describe("moveOverlay", () => {
  it("keeps the box on screen when dragged past the edge", () => {
    const start = placeOverlay(layout, 1920, 1080);
    const moved = moveOverlay(layout, start, -5000, 300, 1920, 1080);
    expect(moved.x).toBe(0);
    expect(moved.y).toBe(1);
  });

  it("round-trips through placeOverlay", () => {
    const start = placeOverlay({ ...layout, x: 0.5, y: 0.5 }, 1920, 1080);
    const moved = moveOverlay(layout, start, 100, -50, 1920, 1080);
    const box = placeOverlay(moved, 1920, 1080);
    expect(box.left).toBe(start.left + 100);
    expect(box.top).toBe(start.top - 50);
  });
});

describe("resizeOverlay", () => {
  it("dragging the left corner keeps the right edge in place", () => {
    const start = placeOverlay({ ...layout, x: 0.5, y: 0.2 }, 1920, 1080);
    const resized = resizeOverlay(start, "left", -100, 48, 1920, 1080);
    expect(resized.width).toBe(440);
    expect(resized.lines).toBe(14);
    const box = placeOverlay(resized, 1920, 1080);
    expect(box.left + box.width).toBe(start.left + start.width);
    expect(box.top).toBe(start.top);
  });

  it("clamps width and lines", () => {
    const start = placeOverlay({ ...layout, x: 0, y: 0 }, 1920, 1080);
    const resized = resizeOverlay(start, "right", -1000, -1000, 1920, 1080);
    expect(resized.width).toBe(200);
    expect(resized.lines).toBe(3);
  });
});
