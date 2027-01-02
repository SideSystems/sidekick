import { expect, it } from "vitest";
import { cellAt } from "./blockDrag";

// Twelve columns of 76 px with gaps of 12; rows 56, 200 and 56 px high.
const grid = { left: 100, top: 50, width: 1044 };
const rows = [56, 200, 56];

it("gives the column and the row under the point, whatever the height of the rows", () => {
  expect(cellAt({ x: 100, y: 50 }, grid, rows)).toEqual({ x: 0, y: 0 });
  expect(cellAt({ x: 100 + 88 * 3 + 5, y: 50 + 68 + 190 }, grid, rows)).toEqual({ x: 3, y: 1 });
  expect(cellAt({ x: 100 + 1040, y: 50 + 68 + 212 + 10 }, grid, rows)).toEqual({ x: 11, y: 2 });
});

it("stays in the grid outside of it", () => {
  expect(cellAt({ x: 0, y: 0 }, grid, rows)).toEqual({ x: 0, y: 0 });
  expect(cellAt({ x: 5000, y: 5000 }, grid, rows)).toEqual({ x: 11, y: 2 });
});
