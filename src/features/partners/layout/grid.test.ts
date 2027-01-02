import { describe, expect, it } from "vitest";
import { COLS, firstFree, MAX_ROWS, place, readingOrder, type Spot } from "./grid";

const spot = (id: string, x: number, y: number, w: number, h: number): Spot => ({ id, x, y, w, h });
const where = (blocks: Spot[]) => blocks.map((b) => [b.id, b.x, b.y]);

describe("place", () => {
  it("pushes down what the moved block covers, and what that covers", () => {
    const blocks = [spot("a", 0, 0, 4, 2), spot("b", 0, 2, 4, 1), spot("c", 6, 0, 4, 2)];
    expect(where(place(blocks, spot("a", 0, 1, 4, 2))!)).toEqual([
      ["a", 0, 1],
      ["b", 0, 3],
      ["c", 6, 0],
    ]);
    const pile = [spot("c", 0, 3, 4, 1), spot("b", 0, 2, 4, 1), spot("a", 6, 0, 4, 2)];
    expect(where(place(pile, spot("a", 0, 1, 4, 2))!)).toEqual([
      ["c", 0, 4],
      ["b", 0, 3],
      ["a", 0, 1],
    ]);
  });

  it("keeps free gaps", () => {
    const blocks = [spot("a", 0, 0, 4, 1), spot("b", 0, 5, 4, 1)];
    expect(where(place(blocks, spot("a", 4, 0, 4, 1))!)).toEqual([
      ["a", 4, 0],
      ["b", 0, 5],
    ]);
  });

  it("adds a new block at the end", () =>
    expect(where(place([spot("a", 0, 0, 4, 1)], spot("n", 0, 0, 4, 1))!)).toEqual([
      ["a", 0, 1],
      ["n", 0, 0],
    ]));

  it("refuses a move off the grid, or one that pushes a block off it", () => {
    expect(place([spot("a", 0, 0, 4, 1), spot("b", 0, 27, 4, 1)], spot("a", 0, 27, 4, 1))).toBeNull();
    for (const bad of [spot("a", -1, 0, 4, 1), spot("a", 9, 0, 4, 1), spot("a", 0, -1, 4, 1), spot("a", 0, 27, 4, 2)])
      expect(place([], bad)).toBeNull();
  });
});

describe("firstFree", () => {
  it("finds a gap between blocks", () =>
    expect(firstFree([spot("a", 0, 0, 4, 2), spot("b", 8, 0, 4, 2)], { w: 4, h: 2 })).toEqual({ x: 4, y: 0 }));
  it("gives null on a full grid", () => expect(firstFree([spot("a", 0, 0, COLS, MAX_ROWS)], { w: 1, h: 1 })).toBeNull());
});

it("readingOrder goes row by row", () =>
  expect(readingOrder([spot("a", 0, 2, 1, 1), spot("b", 6, 0, 1, 1), spot("c", 0, 0, 1, 1)]).map((b) => b.id)).toEqual(["c", "b", "a"]));
