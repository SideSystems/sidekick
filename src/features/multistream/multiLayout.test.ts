import { describe, expect, it } from "vitest";
import { computeMultiGrid, effectiveChatDock, resizeBetweenEdge } from "./multiLayout";
import { DEFAULT_SPLIT } from "./multiStore";

describe("effectiveChatDock", () => {
  it("allows tile only for 3 streams in grid and between for 2+ streams", () => {
    expect(effectiveChatDock("tile", "grid", 3)).toBe("tile");
    expect(effectiveChatDock("tile", "grid", 2)).toBe("right");
    expect(effectiveChatDock("tile", "stack", 3)).toBe("right");
    expect(effectiveChatDock("between", "grid", 2)).toBe("between");
    expect(effectiveChatDock("between", "stack", 2)).toBe("between");
    expect(effectiveChatDock("between", "grid", 1)).toBe("right");
    expect(effectiveChatDock("left", "grid", 1)).toBe("left");
  });
});

describe("computeMultiGrid", () => {
  it("stacks streams vertically with a row split for 2 streams", () => {
    const res = computeMultiGrid("stack", 2, "right", DEFAULT_SPLIT, 360, false);
    expect(res.style.gridTemplateColumns).toBe("minmax(0,1fr)");
    expect(res.tiles).toEqual([
      { gridColumn: 1, gridRow: 1 },
      { gridColumn: 1, gridRow: 2 },
    ]);
    expect(res.showRowSeam).toBe(true);
    expect(res.showColSeam).toBe(false);
  });

  it("places chat between two streams in grid and stack layouts", () => {
    const grid = computeMultiGrid("grid", 2, "between", DEFAULT_SPLIT, 340, true);
    expect(grid.chat).toEqual({ gridColumn: 2, gridRow: 1 });
    expect(grid.tiles).toEqual([
      { gridColumn: 1, gridRow: 1 },
      { gridColumn: 3, gridRow: 1 },
    ]);

    const stack = computeMultiGrid("stack", 2, "between", DEFAULT_SPLIT, 340, true);
    expect(stack.chat).toEqual({ gridColumn: 1, gridRow: 2 });
    expect(stack.tiles).toEqual([
      { gridColumn: 1, gridRow: 1 },
      { gridColumn: 1, gridRow: 3 },
    ]);
  });

  it("places chat into the 4th grid cell when 3 streams are open", () => {
    const tile = computeMultiGrid("grid", 3, "tile", DEFAULT_SPLIT, 340, true);
    expect(tile.effectiveDock).toBe("tile");
    expect(tile.chat).toEqual({ gridColumn: 2, gridRow: 2 });
    expect(tile.tiles).toHaveLength(3);
  });

  it("shifts stream columns right when chat is docked on the left", () => {
    const left = computeMultiGrid("grid", 2, "left", DEFAULT_SPLIT, 320, true);
    expect(left.chat).toEqual({ gridColumn: 1, gridRow: 1 });
    expect(left.tiles).toEqual([
      { gridColumn: 2, gridRow: 1 },
      { gridColumn: 3, gridRow: 1 },
    ]);
  });
});

describe("resizeBetweenEdge", () => {
  it("shrinks chat from its right edge while keeping the left stream width constant", () => {
    // 800 | 600 | 200 -> drag right edge left by 200px => 800 | 400 | 400
    const next = resizeBetweenEdge({
      edge: "right",
      dx: -200,
      leftPx: 800,
      chatPx: 600,
      rightPx: 200,
      minChat: 260,
      maxChat: 900,
      minShare: 0.15,
      maxShare: 0.85,
    });
    expect(next.chatWidth).toBe(400);
    expect(next.splitShare).toBeCloseTo(800 / (800 + 400), 5);
  });

  it("shrinks chat from its left edge while keeping the right stream width constant", () => {
    // 600 | 600 | 400 -> drag left edge right by 150px => 750 | 450 | 400
    const next = resizeBetweenEdge({
      edge: "left",
      dx: 150,
      leftPx: 600,
      chatPx: 600,
      rightPx: 400,
      minChat: 260,
      maxChat: 900,
      minShare: 0.15,
      maxShare: 0.85,
    });
    expect(next.chatWidth).toBe(450);
    expect(next.splitShare).toBeCloseTo(750 / (750 + 400), 5);
  });
});
