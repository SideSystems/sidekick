import { z } from "zod";
import { create } from "zustand";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import {
  DEFAULT_LAYOUT,
  WIDGETS,
  addWidget,
  insertWidget,
  isValidLayout,
  widgetIds,
  moveWidget as moveInTree,
  removeWidget,
  resizeSplit,
  type LayoutNode,
  type Side,
  type WidgetId,
} from "./layoutTree";

export { WIDGETS, type WidgetId } from "./layoutTree";

/** What is written to disk. `hidden` is how earlier versions kept a layout: the widgets left out of the default one. */
const StoredSchema = z.object({
  layout: z.unknown().optional(),
  hidden: z.array(z.string()).max(30).optional(),
  /** Kinds of mod action the feed leaves out. */
  hiddenEvents: z.array(z.string()).max(30).default([]),
  /** Kinds of channel activity the feed leaves out. */
  hiddenActivity: z.array(z.string()).max(30).default([]),
  /** The widgets there were when this was written: one added to the app since then shows up in the saved layout. */
  known: z.array(z.string()).max(30).optional(),
});
type Stored = z.infer<typeof StoredSchema>;

interface State {
  /** The widgets and how they are laid out and sized; a widget missing from it is hidden. Null when every widget is hidden. */
  layout: LayoutNode | null;
  hiddenEvents: string[];
  hiddenActivity: string[];
}

const STORAGE_KEY = "mod-dashboard-layout";

export const useModDashLayout = create<State>(() => ({ layout: DEFAULT_LAYOUT, hiddenEvents: [], hiddenActivity: [] }));

/** Every widget but the ones added since `known` was written (unban requests, channel stats). */
const BEFORE_KNOWN: readonly string[] = WIDGETS.map((w) => w.id).filter((id) => id !== "unbans" && id !== "stats");

/** Widgets new to a saved layout go in, under the redemptions (or wherever there is room). One the user hid later stays hidden. */
export function withNewWidgets(layout: LayoutNode, known: readonly string[]): LayoutNode {
  const present = new Set<string>(widgetIds(layout));
  return WIDGETS.map((w) => w.id)
    .filter((id) => !known.includes(id) && !present.has(id))
    .reduce(
      (tree, id) => (widgetIds(tree).includes("redemptions") ? insertWidget(tree, id, "redemptions", "bottom") : addWidget(tree, id)),
      layout,
    );
}

function fromStored(stored: Stored): State {
  const known = new Set<string>(WIDGETS.map((w) => w.id));
  let layout: LayoutNode | null = DEFAULT_LAYOUT;
  if (stored.layout === null) layout = null;
  else if (isValidLayout(stored.layout)) layout = withNewWidgets(stored.layout, stored.known ?? BEFORE_KNOWN);
  else if (stored.hidden) {
    layout = stored.hidden
      .filter((id): id is WidgetId => known.has(id))
      .reduce<LayoutNode | null>((tree, id) => removeWidget(tree, id), DEFAULT_LAYOUT);
  }
  return { layout, hiddenEvents: stored.hiddenEvents, hiddenActivity: stored.hiddenActivity };
}

export async function loadModDashLayout(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, StoredSchema).catch(() => undefined);
  if (stored) useModDashLayout.setState(fromStored(stored));
  followPersisted(STORAGE_KEY, StoredSchema, (next) => useModDashLayout.setState(fromStored(next)));
}

function persist(): void {
  const { layout, hiddenEvents, hiddenActivity } = useModDashLayout.getState();
  void writePersisted(STORAGE_KEY, { layout, hiddenEvents, hiddenActivity, known: WIDGETS.map((w) => w.id) });
}

function save(change: Partial<State>): void {
  useModDashLayout.setState(change);
  persist();
}

export function hideWidget(id: WidgetId): void {
  save({ layout: removeWidget(useModDashLayout.getState().layout, id) });
}

export function showWidget(id: WidgetId): void {
  save({ layout: addWidget(useModDashLayout.getState().layout, id) });
}

export function moveWidget(id: WidgetId, targetId: WidgetId, side: Side): void {
  save({ layout: moveInTree(useModDashLayout.getState().layout, id, targetId, side) });
}

/**
 * Drags the edge between two neighbours, from the layout as it was when the drag began (`start`), so every move is measured from
 * there. While it is being dragged only the screen follows (`commit` false); the last move is written to disk. `share` is the part
 * of the split's whole the edge has moved by, and `containerPx` that split's size on screen, which the least size of the widgets is measured in.
 */
export function resizeFrom(
  start: LayoutNode,
  path: readonly number[],
  index: number,
  share: number,
  containerPx: number,
  commit: boolean,
): void {
  const next = resizeSplit(start, path, index, share, containerPx);
  if (commit) save({ layout: next });
  else useModDashLayout.setState({ layout: next });
}

export function setHiddenEvents(hiddenEvents: string[]): void {
  save({ hiddenEvents });
}

export function setHiddenActivity(hiddenActivity: string[]): void {
  save({ hiddenActivity });
}

/** Back to the default layout. The feed filters stay as they are. */
export function resetModDashLayout(): void {
  save({ layout: DEFAULT_LAYOUT });
}
