/** Dragging blocks from the palette and around the grid, and pulling their corner. Nothing is saved before the block is let go. */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragStartEvent } from "@dnd-kit/core";
import { t } from "@/i18n";
import { BlockView } from "../layout/BlockView";
import { PaintContext, type BlockContext } from "../layout/blocks/parts";
import { COLS, MAX_ROWS, place } from "../layout/grid";
import { paintOn } from "../layout/LayoutGrid";
import { paintPlace, paintProps } from "../layout/paint";
import { BLOCKS, type Block, type BlockType } from "../layout/schema";
import { cellAt, GAP, measureGrid, ROW } from "./blockDrag";
import { useDraft } from "./draft";
import { say } from "./notice";

export const NO_ROOM = "The block does not fit there";
export const paletteId = (type: BlockType) => `new:${type}`;

interface Dnd {
  grid: RefObject<HTMLDivElement | null>;
  /** The blocks as they would end up; null while nothing is being moved. */
  preview: Block[] | null;
  /** The block being moved or resized. */
  moving: string | null;
  resize(block: Block, event: ReactPointerEvent): void;
}
const Context = createContext<Dnd | null>(null);
export const useBlockDnd = () => useContext(Context)!;

interface Drag {
  block: Block;
  isNew: boolean;
  from: Block[];
  /** From the block's corner to the pointer that holds it. */
  offset: { x: number; y: number };
  grid: ReturnType<typeof measureGrid>;
  size: { width: number; height: number };
  to: { x: number; y: number } | null;
}

/** The block under the pointer. It is drawn outside the canvas, so it brings the colours of the page and its own along. */
function Held({ drag: { block, size, grid }, ctx }: { drag: Drag; ctx: BlockContext }) {
  const layout = useDraft((s) => s.content.layout);
  const page = layout.page && paintPlace(layout.page);
  const painted = paintOn(layout, page)(block);
  const { style: colors, ...colorData } = paintProps(painted);
  return (
    <div {...(page && paintProps(page))}>
      <div
        {...colorData}
        className="cursor-grabbing rounded-2xl opacity-95 shadow-[var(--shadow-pop)]"
        style={{
          ...colors,
          borderRadius: painted.radius,
          width: size.width / grid.scale,
          height: size.height / grid.scale,
          transform: `scale(${grid.scale})`,
          transformOrigin: "0 0",
        }}
      >
        <PaintContext value={painted}>
          <BlockView block={block} ctx={ctx} />
        </PaintContext>
      </div>
    </div>
  );
}

export function BlockDnd({ ctx, children }: { ctx: BlockContext; children: ReactNode }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const stopResize = useRef<(() => void) | null>(null);
  const [preview, setPreview] = useState<Block[] | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  // dnd-kit's own distance counts the scrolling in; the pointer's place does not.
  useEffect(() => {
    const follow = (event: PointerEvent) => void (pointer.current = { x: event.clientX, y: event.clientY });
    window.addEventListener("pointerdown", follow, true);
    window.addEventListener("pointermove", follow, true);
    return () => {
      window.removeEventListener("pointerdown", follow, true);
      window.removeEventListener("pointermove", follow, true);
      stopResize.current?.();
    };
  }, []);

  const start = ({ active, activatorEvent }: DragStartEvent) => {
    const id = String(active.id);
    const from = useDraft.getState().content.layout.blocks;
    const isNew = id.startsWith("new:");
    const block = isNew ? ({ ...BLOCKS[id.slice(4) as BlockType].create(), id, x: 0, y: 0 } as Block) : from.find((b) => b.id === id);
    const held = (activatorEvent.target as Element).closest("[data-drag]")?.getBoundingClientRect();
    if (!block || !held || !grid.current) return;
    const at = activatorEvent as PointerEvent;
    const measured = measureGrid(grid.current);
    drag.current = {
      block,
      isNew,
      from,
      offset: { x: at.clientX - held.left, y: at.clientY - held.top },
      grid: measured,
      size: isNew
        ? { width: (block.w * measured.column - GAP) * measured.scale, height: (block.h * (ROW + GAP) - GAP) * measured.scale }
        : { width: held.width, height: held.height },
      to: null,
    };
    if (!isNew) useDraft.getState().select(id);
    setMoving(id);
    setPreview(from);
  };

  const move = () => {
    const d = drag.current;
    if (!d) return;
    const view = grid.current?.closest("[data-canvas]")?.getBoundingClientRect();
    const { x, y } = pointer.current;
    if (!view || x < view.left || x > view.right || y < view.top || y > view.bottom) {
      d.to = null;
      return setPreview(d.from);
    }
    // The block goes where its first cell is, more or less: from the middle of that cell.
    const corner = d.grid.at(x - d.offset.x, y - d.offset.y);
    const cell = cellAt({ x: corner.x + d.grid.column / 2, y: corner.y + ROW / 2 }, { left: 0, top: 0, width: d.grid.width }, d.grid.rows);
    const to = { x: Math.min(cell.x, COLS - d.block.w), y: Math.min(cell.y, MAX_ROWS - d.block.h) };
    if (d.to && d.to.x === to.x && d.to.y === to.y) return;
    const next = place(d.from, { ...d.block, ...to });
    d.to = next && to;
    setPreview(next ?? d.from);
  };

  const end = (keep: boolean) => {
    const d = drag.current;
    drag.current = null;
    setPreview(null);
    setMoving(null);
    if (!d || !keep || !d.to) return;
    const { add, move: moveTo } = useDraft.getState();
    if (!(d.isNew ? add(d.block.type, d.to) : moveTo(d.block.id, d.to))) say(t(NO_ROOM));
  };

  const resize = (block: Block, event: ReactPointerEvent) => {
    if (!grid.current || event.button !== 0) return;
    // Not a drag of the block, and no selecting of text.
    event.stopPropagation();
    event.preventDefault();
    const measured = measureGrid(grid.current);
    const from = useDraft.getState().content.layout.blocks;
    const look = BLOCKS[block.type].looks.find((l) => l.name === block.look)!;
    let size = { w: block.w, h: block.h };
    useDraft.getState().select(block.id);
    setMoving(block.id);
    const onMove = (e: PointerEvent) => {
      const p = measured.at(e.clientX, e.clientY);
      const row = cellAt({ x: 0, y: p.y - ROW / 2 }, { left: 0, top: 0, width: measured.width }, measured.rows).y;
      const next = {
        w: Math.min(COLS - block.x, Math.max(look.minW, Math.round((p.x + GAP / 2) / measured.column) - block.x)),
        h: Math.min(MAX_ROWS - block.y, Math.max(look.minH, row - block.y + 1)),
      };
      const placed = place(from, { ...block, ...next });
      if (!placed) return;
      size = next;
      setPreview(placed);
    };
    const finish = (keep: boolean) => {
      stopResize.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      setPreview(null);
      setMoving(null);
      if (keep && (size.w !== block.w || size.h !== block.h)) useDraft.getState().move(block.id, size);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    stopResize.current = onCancel;
  };

  const held = moving && drag.current;
  return (
    <DndContext sensors={sensors} onDragStart={start} onDragMove={move} onDragEnd={() => end(true)} onDragCancel={() => end(false)}>
      <Context value={{ grid, preview, moving, resize }}>{children}</Context>
      {createPortal(
        <DragOverlay dropAnimation={null} zIndex={200} style={held ? held.size : undefined}>
          {held && <Held drag={held} ctx={ctx} />}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
