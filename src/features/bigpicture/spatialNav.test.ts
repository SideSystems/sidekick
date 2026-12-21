import { describe, expect, it } from "vitest";
import { pickNext, type NavRect } from "./spatialNav";

const box = (col: number, row: number): NavRect => ({ left: col * 120, top: row * 100, right: col * 120 + 100, bottom: row * 100 + 80 });

// 3 columns x 2 rows, row-major: 0 1 2 / 3 4 5
const grid = [box(0, 0), box(1, 0), box(2, 0), box(0, 1), box(1, 1), box(2, 1)];

describe("pickNext", () => {
  it("moves along rows and columns of a grid", () => {
    expect(pickNext(grid[0]!, grid, "right")).toBe(1);
    expect(pickNext(grid[1]!, grid, "right")).toBe(2);
    expect(pickNext(grid[2]!, grid, "left")).toBe(1);
    expect(pickNext(grid[1]!, grid, "down")).toBe(4);
    expect(pickNext(grid[4]!, grid, "up")).toBe(1);
  });

  it("returns -1 at the edge", () => {
    expect(pickNext(grid[2]!, grid, "right")).toBe(-1);
    expect(pickNext(grid[0]!, grid, "up")).toBe(-1);
    expect(pickNext(grid[5]!, grid, "down")).toBe(-1);
  });

  it("never picks itself or something behind", () => {
    expect(pickNext(grid[3]!, grid, "left")).toBe(-1);
    expect(pickNext(grid[3]!, [grid[3]!], "down")).toBe(-1);
  });

  it("prefers the tile straight ahead over a nearer one off to the side", () => {
    const from = box(0, 0);
    const ahead = { left: 0, top: 300, right: 100, bottom: 380 };
    const beside = { left: 140, top: 100, right: 240, bottom: 180 };
    expect(pickNext(from, [beside, ahead], "down")).toBe(1);
  });

  it("goes from a wide row to the nearest tile below it", () => {
    const bar = { left: 0, top: 0, right: 600, bottom: 40 };
    const tiles = [box(0, 1), box(1, 1), box(4, 1)];
    expect(pickNext({ left: 250, top: 0, right: 330, bottom: 40 }, tiles, "down")).toBe(1);
    expect(pickNext(bar, tiles, "down")).toBeGreaterThanOrEqual(0);
  });

  it("stays in its row however far the next one is, before dropping to a nearer row", () => {
    const search = { left: 900, top: 0, right: 940, bottom: 40 };
    const tab = { left: 100, top: 0, right: 200, bottom: 40 };
    const nearTile = { left: 700, top: 120, right: 800, bottom: 200 };
    expect(pickNext(search, [nearTile, tab], "left")).toBe(1);
  });
});
