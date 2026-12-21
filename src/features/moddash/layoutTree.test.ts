import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUT,
  WIDGETS,
  addWidget,
  insertWidget,
  isValidLayout,
  minSize,
  moveWidget,
  removeWidget,
  resizeSplit,
  widgetIds,
  type LayoutNode,
} from "./layoutTree";

const leaf = (id: "chat" | "info" | "preview" | "session"): LayoutNode => ({ kind: "widget", id });
const split = (dir: "row" | "column", ...nodes: [LayoutNode, number][]): LayoutNode => ({
  kind: "split",
  dir,
  children: nodes.map(([node, weight]) => ({ node, weight })),
});

describe("the default layout", () => {
  it("has every widget once and is valid", () => {
    expect(widgetIds(DEFAULT_LAYOUT).sort()).toEqual(WIDGETS.map((w) => w.id).sort());
    expect(isValidLayout(DEFAULT_LAYOUT)).toBe(true);
  });
});

describe("removeWidget", () => {
  it("collapses a split that is left with one child", () => {
    const tree = split("row", [leaf("chat"), 1], [split("column", [leaf("info"), 1], [leaf("preview"), 1]), 1]);
    expect(removeWidget(tree, "preview")).toEqual(split("row", [leaf("chat"), 1], [leaf("info"), 1]));
  });
  it("returns null when the last widget goes", () => {
    expect(removeWidget(leaf("chat"), "chat")).toBeNull();
  });
  it("leaves the tree alone for a widget that is not in it", () => {
    expect(removeWidget(leaf("chat"), "info")).toEqual(leaf("chat"));
  });
});

describe("insertWidget", () => {
  it("puts a widget beside the target and splits the target's space", () => {
    const tree = split("row", [leaf("chat"), 3], [leaf("info"), 1]);
    const next = insertWidget(tree, "preview", "chat", "left");
    expect(next).toEqual(split("row", [leaf("preview"), 1.5], [leaf("chat"), 1.5], [leaf("info"), 1]));
  });
  it("starts a column inside a row when dropped above", () => {
    const next = insertWidget(split("row", [leaf("chat"), 1], [leaf("info"), 1]), "preview", "info", "top");
    expect(next).toEqual(split("row", [leaf("chat"), 1], [split("column", [leaf("preview"), 1], [leaf("info"), 1]), 1]));
  });
});

describe("moveWidget", () => {
  it("moves a widget and keeps each one exactly once", () => {
    const next = moveWidget(DEFAULT_LAYOUT, "chat", "preview", "bottom");
    expect(widgetIds(next).sort()).toEqual(WIDGETS.map((w) => w.id).sort());
    expect(isValidLayout(next)).toBe(true);
  });
  it("does nothing for a drop on itself", () => {
    expect(moveWidget(DEFAULT_LAYOUT, "chat", "chat", "left")).toBe(DEFAULT_LAYOUT);
  });
});

describe("addWidget", () => {
  it("shows a hidden widget as a column at the right edge", () => {
    const tree = split("row", [leaf("chat"), 3], [leaf("info"), 1]);
    expect(addWidget(tree, "preview")).toEqual(split("row", [leaf("chat"), 3], [leaf("info"), 1], [leaf("preview"), 1.5]));
  });
  it("does not add one that is already there", () => {
    expect(addWidget(DEFAULT_LAYOUT, "chat")).toBe(DEFAULT_LAYOUT);
  });
});

describe("resizeSplit", () => {
  const tree = split("row", [leaf("chat"), 1], [leaf("info"), 1]);
  it("moves the edge by a part of the whole", () => {
    expect(resizeSplit(tree, [], 0, 0.25, 1000)).toEqual(split("row", [leaf("chat"), 1.5], [leaf("info"), 0.5]));
  });
  it("stops where the widget beside it still has its minimum width", () => {
    // 1000 px for a total weight of 2: the info widget needs 220 px, so 0.44.
    const next = resizeSplit(tree, [], 0, 5, 1000);
    expect(next.kind === "split" && next.children[1]?.weight).toBeCloseTo(0.44);
    const other = resizeSplit(tree, [], 0, -5, 1000);
    expect(other.kind === "split" && other.children[0]?.weight).toBeCloseTo(0.6);
  });
  it("leaves the edge alone when the container is too small for both widgets", () => {
    expect(resizeSplit(tree, [], 0, 0.1, 400)).toBe(tree);
  });
  it("reaches a split inside another", () => {
    const nested = split("row", [leaf("chat"), 1], [split("column", [leaf("info"), 1], [leaf("preview"), 1]), 1]);
    const next = resizeSplit(nested, [1], 0, 0.5, 1000);
    const inner = next.kind === "split" ? next.children[1]?.node : null;
    expect(inner && inner.kind === "split" && inner.children[0]?.weight).toBeGreaterThan(1);
  });
});

describe("minSize", () => {
  it("adds up along a split and takes the biggest across it, with the bars between", () => {
    const row = split("row", [leaf("chat"), 1], [leaf("info"), 1]);
    expect(minSize(row, "width")).toBe(300 + 8 + 220);
    expect(minSize(row, "height")).toBe(160);
    const column = split("column", [leaf("session"), 1], [leaf("preview"), 1]);
    expect(minSize(column, "height")).toBe(104 + 8 + 140);
    expect(minSize(column, "width")).toBe(220);
  });
});

describe("isValidLayout", () => {
  it("refuses a widget twice, an unknown one and a split of one", () => {
    expect(isValidLayout(split("row", [leaf("chat"), 1], [leaf("chat"), 1]))).toBe(false);
    expect(isValidLayout({ kind: "widget", id: "nope" })).toBe(false);
    expect(isValidLayout(split("row", [leaf("chat"), 1]))).toBe(false);
    expect(isValidLayout(split("row", [leaf("chat"), 0], [leaf("info"), 1]))).toBe(false);
  });
});
