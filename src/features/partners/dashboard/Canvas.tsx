import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useDraggable } from "@dnd-kit/core";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockView } from "../layout/BlockView";
import { PaintContext, type BlockContext } from "../layout/blocks/parts";
import { COLS, MAX_ROWS, readingOrder } from "../layout/grid";
import { gridStyle, paintOn, spotStyle, Zone } from "../layout/LayoutGrid";
import { blockProblem } from "../layout/links";
import { paintPlace, paintProps, type Paint } from "../layout/paint";
import { BLOCKS, type Block } from "../layout/schema";
import { NO_ROOM, useBlockDnd } from "./BlockDnd";
import { useDraft } from "./draft";
import { say } from "./notice";

/** How wide the blocks are for a viewer with a large window, and with a small one. */
export const WIDE_PX = 1080;
const NARROW_PX = 560;
/** Free rows under the last block, to drag to. */
const SPARE_ROWS = 2;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function onKey(block: Block, narrow: boolean, event: KeyboardEvent) {
  const { move, remove } = useDraft.getState();
  if (event.key === "Delete") {
    event.preventDefault();
    return remove(block.id);
  }
  const step = ARROWS[event.key];
  if (!step || narrow || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const [dx, dy] = step;
  move(block.id, event.shiftKey ? { w: block.w + dx, h: block.h + dy } : { x: block.x + dx, y: block.y + dy }) || say(t(NO_ROOM));
}

function CanvasBlock({ block, ctx, narrow, painted }: { block: Block; ctx: BlockContext; narrow: boolean; painted: Paint }) {
  const { moving, resize } = useBlockDnd();
  const selected = useDraft((s) => s.selected === block.id);
  const select = useDraft((s) => s.select);
  const { setNodeRef, listeners } = useDraggable({ id: block.id, disabled: narrow });
  const problem = blockProblem(block);
  const name = t(BLOCKS[block.type].label);
  const { style: colors, ...colorData } = paintProps(painted);
  return (
    <div
      ref={setNodeRef}
      data-drag
      data-block={block.id}
      {...colorData}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={block.title ? `${name}: ${block.title}` : name}
      {...listeners}
      onFocus={() => select(block.id)}
      onClick={() => select(block.id)}
      onKeyDown={(event) => onKey(block, narrow, event)}
      style={{ ...colors, borderRadius: painted.radius, ...spotStyle(block, narrow) }}
      className={cn(
        "group/spot relative min-w-0 rounded-2xl outline-none select-none",
        // The line is inside the block: one around it leaves traces on the scaled canvas when it goes away.
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-inset",
        !narrow && "cursor-grab touch-none",
        selected
          ? "after:ring-2 after:ring-signal"
          : "hover:after:ring-2 hover:after:ring-seam-strong focus-visible:after:ring-2 focus-visible:after:ring-signal",
        moving === block.id && "opacity-40",
      )}
    >
      <div inert className="pointer-events-none h-full">
        <PaintContext value={painted}>
          <BlockView block={block} ctx={ctx} />
        </PaintContext>
      </div>
      {problem && (
        <span className="absolute -top-2 right-2 z-10 rounded-full bg-alert px-2 py-0.5 text-2xs font-semibold text-white">
          {t(problem)}
        </span>
      )}
      {!narrow && (
        <span
          aria-hidden
          onPointerDown={(event) => resize(block, event)}
          className={cn(
            "absolute right-0 bottom-0 size-6 cursor-nwse-resize touch-none opacity-0 group-hover/spot:opacity-100 after:absolute after:right-1.5 after:bottom-1.5 after:size-2.5 after:rounded-br-[6px] after:border-r-2 after:border-b-2 after:border-signal",
            selected && "opacity-100",
          )}
        />
      )}
    </div>
  );
}

/** Blocks that were pushed away glide to their new places. */
function useGlide(grid: RefObject<HTMLDivElement | null>, blocks: readonly Block[], moving: string | null) {
  const places = useRef(new Map<string, { left: number; top: number }>());
  useLayoutEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { left: number; top: number }>();
    for (const el of grid.current?.querySelectorAll<HTMLElement>("[data-block]") ?? []) {
      const id = el.dataset.block!;
      // Offsets, not the box on the screen: they know nothing of the preview's scale or of a glide that still runs.
      const place = { left: el.offsetLeft, top: el.offsetTop };
      const was = places.current.get(id);
      next.set(id, place);
      if (still || !was || id === moving || (was.left === place.left && was.top === place.top)) continue;
      el.animate([{ translate: `${was.left - place.left}px ${was.top - place.top}px` }, { translate: "0 0" }], {
        duration: 200,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
    }
    places.current = next;
  }, [grid, blocks, moving]);
}

/** The channel's blocks as viewers will see them, in a window of the chosen width, scaled to fit. `children` is what stands above them. */
export function Canvas({ ctx, narrow, children }: { ctx: BlockContext; narrow: boolean; children: ReactNode }) {
  const { grid, preview, moving } = useBlockDnd();
  const layout = useDraft((s) => s.content.layout);
  const saved = layout.blocks;
  const page = layout.page && paintPlace(layout.page);
  const paintOf = paintOn(layout, page);
  const select = useDraft((s) => s.select);
  const blocks = preview ?? saved;
  const view = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0 });
  const width = narrow ? NARROW_PX : WIDE_PX;
  useLayoutEffect(() => {
    const measure = () => {
      if (!view.current || !stage.current) return;
      const scale = Math.min(1, view.current.clientWidth / width);
      const height = stage.current.offsetHeight * scale;
      setFit((was) => (was.scale === scale && was.height === height ? was : { scale, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view.current!);
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, [width]);
  useGlide(grid, blocks, moving);

  const rows = narrow ? 0 : Math.min(MAX_ROWS, Math.max(5, ...blocks.map((b) => b.y + b.h + SPARE_ROWS)));
  // No empty cells under the blocks: they would show through a clear one.
  const taken = (x: number, y: number) => blocks.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const { style: colors, ...colorData } = page ? paintProps(page) : {};
  return (
    <div
      data-canvas
      {...colorData}
      style={{ ...colors, background: page?.background }}
      className={cn(
        "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto py-3 [scrollbar-width:thin]",
        page ? "rounded-2xl px-3" : "px-1",
      )}
      onPointerDown={(event) => !(event.target as Element).closest("[data-block]") && select(null)}
    >
      <div ref={view} className="relative" style={{ height: fit.height }}>
        <div
          ref={stage}
          className="absolute top-0 left-1/2 pb-8"
          style={{ width, marginLeft: (-width * fit.scale) / 2, transform: `scale(${fit.scale})`, transformOrigin: "0 0" }}
        >
          {children}
          <Zone look={layout}>
            <div ref={grid} className="relative grid gap-3" style={gridStyle(narrow)}>
              {Array.from({ length: rows * COLS }, (_, i) => [i % COLS, Math.floor(i / COLS)] as const)
                .filter(([x, y]) => !taken(x, y))
                .map(([x, y]) => (
                  <span
                    key={`${x} ${y}`}
                    aria-hidden
                    className="rounded-xl bg-paper/[0.025]"
                    style={{ gridColumn: x + 1, gridRow: y + 1 }}
                  />
                ))}
              {readingOrder(blocks).map((block) => (
                <CanvasBlock key={block.id} block={block} ctx={ctx} narrow={narrow} painted={paintOf(block)} />
              ))}
            </div>
          </Zone>
          {saved.length === 0 && !preview && (
            <p className="pointer-events-none absolute inset-x-0 bottom-32 text-center text-lg text-mist">
              {t("Drag a block here, or click one on the left. Viewers see nothing until you publish.")}
            </p>
          )}
          {narrow && (
            <p className="pt-4 text-center text-sm text-fog">{t("In a small window the blocks follow one another. Move them in Wide.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
