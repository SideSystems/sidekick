import { t } from "@/i18n";

/**
 * The moderator dashboard's layout as a tree: a split lays its children out in a row or a column, each with a weight (its share of
 * the space), and a leaf is one widget. A widget that is not in the tree is hidden. Every edit returns a new, normalised tree: no
 * empty split, no split with a single child, no split directly inside a split of its own direction.
 */

/** The widgets of the moderator dashboard, in the order the menu lists them. */
export const WIDGETS = [
  {
    id: "session",
    get title() {
      return t("Session info");
    },
  },
  {
    id: "preview",
    get title() {
      return t("Stream preview");
    },
  },
  {
    id: "activity",
    get title() {
      return t("Activity feed");
    },
  },
  {
    id: "modactions",
    get title() {
      return t("Mod actions");
    },
  },
  {
    id: "redemptions",
    get title() {
      return t("Redemptions");
    },
  },
  {
    id: "unbans",
    get title() {
      return t("Unban requests");
    },
  },
  {
    id: "stats",
    get title() {
      return t("Channel stats");
    },
  },
  { id: "chat", title: "Chat" },
  {
    id: "info",
    get title() {
      return t("Stream info");
    },
  },
  {
    id: "actions",
    get title() {
      return t("Channel actions");
    },
  },
] as const;

export type WidgetId = (typeof WIDGETS)[number]["id"];
export type Direction = "row" | "column";
/** Which edge of a widget something is dropped on. */
export type Side = "left" | "right" | "top" | "bottom";

export interface LayoutChild {
  node: LayoutNode;
  /** Share of the split's space; only the ratio between siblings counts. */
  weight: number;
}
export type LayoutNode = { kind: "widget"; id: WidgetId } | { kind: "split"; dir: Direction; children: LayoutChild[] };

/** The room between two neighbours in a split: the bar that resizes them. */
export const HANDLE_PX = 8;

/** The least room each widget needs to be usable, in px. Nothing is dragged, or laid out, smaller than this. */
export const WIDGET_MIN: Record<WidgetId, { width: number; height: number }> = {
  session: { width: 220, height: 104 },
  preview: { width: 220, height: 140 },
  activity: { width: 200, height: 120 },
  modactions: { width: 200, height: 120 },
  redemptions: { width: 220, height: 120 },
  unbans: { width: 220, height: 120 },
  stats: { width: 240, height: 160 },
  chat: { width: 300, height: 160 },
  info: { width: 220, height: 100 },
  actions: { width: 240, height: 160 },
};

/** The least width or height a layout node needs: its widgets' minimums along a split's direction add up, across it the biggest counts. */
export function minSize(node: LayoutNode, axis: "width" | "height"): number {
  if (node.kind === "widget") return WIDGET_MIN[node.id][axis];
  const sizes = node.children.map((c) => minSize(c.node, axis));
  const along = (node.dir === "row") === (axis === "width");
  return along ? sizes.reduce((sum, n) => sum + n, 0) + HANDLE_PX * (sizes.length - 1) : Math.max(...sizes);
}

const widget = (id: WidgetId): LayoutNode => ({ kind: "widget", id });
const split = (dir: Direction, ...children: LayoutChild[]): LayoutNode => ({ kind: "split", dir, children });
const child = (node: LayoutNode, weight: number): LayoutChild => ({ node, weight });

/** The layout the dashboard starts with and goes back to: kick.com's classic one, with the chat in the middle. */
export const DEFAULT_LAYOUT: LayoutNode = split(
  "row",
  child(
    split(
      "column",
      child(widget("session"), 1),
      child(widget("preview"), 5),
      child(split("row", child(widget("activity"), 1), child(widget("modactions"), 1)), 4),
    ),
    6.2,
  ),
  child(widget("chat"), 4.5),
  child(
    split(
      "column",
      child(widget("info"), 2),
      child(widget("actions"), 5),
      child(widget("redemptions"), 3),
      child(widget("unbans"), 3),
      child(widget("stats"), 3),
    ),
    2.6,
  ),
);

export function widgetIds(node: LayoutNode | null): WidgetId[] {
  if (node === null) return [];
  return node.kind === "widget" ? [node.id] : node.children.flatMap((c) => widgetIds(c.node));
}

function normalize(node: LayoutNode): LayoutNode | null {
  if (node.kind === "widget") return node;
  let children: LayoutChild[] = [];
  for (const c of node.children) {
    const inner = normalize(c.node);
    if (!inner) continue;
    if (inner.kind === "split" && inner.dir === node.dir) {
      // A split of the same direction inside this one: its children join this one, sharing the weight it had.
      const total = inner.children.reduce((sum, i) => sum + i.weight, 0);
      children.push(...inner.children.map((i) => child(i.node, (i.weight / total) * c.weight)));
    } else {
      children.push(child(inner, c.weight));
    }
  }
  children = children.filter((c) => c.weight > 0);
  if (children.length === 0) return null;
  if (children.length === 1) return (children[0] as LayoutChild).node;
  return { kind: "split", dir: node.dir, children };
}

/** The layout without this widget (it becomes hidden); null when nothing is left. */
export function removeWidget(tree: LayoutNode | null, id: WidgetId): LayoutNode | null {
  if (tree === null) return null;
  const strip = (node: LayoutNode): LayoutNode | null => {
    if (node.kind === "widget") return node.id === id ? null : node;
    const children = node.children.flatMap((c) => {
      const inner = strip(c.node);
      return inner ? [child(inner, c.weight)] : [];
    });
    return children.length === 0 ? null : { kind: "split", dir: node.dir, children };
  };
  const stripped = strip(tree);
  return stripped && normalize(stripped);
}

/** Puts a widget beside `targetId`, on the given side; the target gives up half of its space. */
export function insertWidget(tree: LayoutNode | null, id: WidgetId, targetId: WidgetId, side: Side): LayoutNode {
  if (tree === null) return widget(id);
  const dir: Direction = side === "left" || side === "right" ? "row" : "column";
  const before = side === "left" || side === "top";
  const put = (node: LayoutNode): LayoutNode => {
    if (node.kind === "widget") {
      if (node.id !== targetId) return node;
      return split(dir, ...(before ? [child(widget(id), 1), child(node, 1)] : [child(node, 1), child(widget(id), 1)]));
    }
    return { kind: "split", dir: node.dir, children: node.children.map((c) => child(put(c.node), c.weight)) };
  };
  return normalize(put(tree)) ?? widget(id);
}

/** Shows a hidden widget: as a new column at the right edge. */
export function addWidget(tree: LayoutNode | null, id: WidgetId): LayoutNode {
  if (tree === null) return widget(id);
  if (widgetIds(tree).includes(id)) return tree;
  return normalize(split("row", child(tree, 4), child(widget(id), 1.5))) ?? widget(id);
}

/** Moves a widget beside another one. A drop on itself changes nothing. */
export function moveWidget(tree: LayoutNode | null, id: WidgetId, targetId: WidgetId, side: Side): LayoutNode | null {
  if (tree === null || id === targetId) return tree;
  return insertWidget(removeWidget(tree, id), id, targetId, side);
}

/**
 * Drags the edge between the children `index` and `index + 1` of the split at `path` (child positions from the root) by `share`,
 * a part of the split's whole: positive grows the first child. `containerPx` is the split's size on screen along its direction:
 * neither child goes under what its widgets need there, and an edge that can't move without that stays where it is.
 */
export function resizeSplit(tree: LayoutNode, path: readonly number[], index: number, share: number, containerPx: number): LayoutNode {
  const edit = (node: LayoutNode, rest: readonly number[]): LayoutNode => {
    if (node.kind === "widget") return node;
    if (rest.length > 0) {
      const [next, ...tail] = rest as [number, ...number[]];
      return { ...node, children: node.children.map((c, i) => (i === next ? child(edit(c.node, tail), c.weight) : c)) };
    }
    const a = node.children[index];
    const b = node.children[index + 1];
    if (!a || !b) return node;
    const total = node.children.reduce((sum, c) => sum + c.weight, 0);
    const pair = a.weight + b.weight;
    const axis = node.dir === "row" ? "width" : "height";
    const minA = (minSize(a.node, axis) / containerPx) * total;
    const minB = (minSize(b.node, axis) / containerPx) * total;
    if (pair < minA + minB) return node;
    const first = Math.min(pair - minB, Math.max(minA, a.weight + share * total));
    return {
      ...node,
      children: node.children.map((c, i) => (i === index ? child(c.node, first) : i === index + 1 ? child(c.node, pair - first) : c)),
    };
  };
  return edit(tree, path);
}

/** Whether a tree read from disk is usable: known widgets, each at most once, sane weights. */
export function isValidLayout(node: unknown): node is LayoutNode {
  const known = new Set<string>(WIDGETS.map((w) => w.id));
  const seen = new Set<string>();
  const ok = (value: unknown, depth: number): boolean => {
    if (depth > 8 || typeof value !== "object" || value === null) return false;
    const n = value as { kind?: unknown; id?: unknown; dir?: unknown; children?: unknown };
    if (n.kind === "widget") {
      if (typeof n.id !== "string" || !known.has(n.id) || seen.has(n.id)) return false;
      seen.add(n.id);
      return true;
    }
    if (n.kind !== "split" || (n.dir !== "row" && n.dir !== "column") || !Array.isArray(n.children) || n.children.length < 2) return false;
    return n.children.every((c: unknown) => {
      const entry = c as { node?: unknown; weight?: unknown };
      return typeof entry.weight === "number" && Number.isFinite(entry.weight) && entry.weight > 0 && ok(entry.node, depth + 1);
    });
  };
  return ok(node, 0);
}
