import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BlockView } from "./BlockView";
import { PaintContext, type BlockContext } from "./blocks/parts";
import { readingOrder, type Spot } from "./grid";
import { paint, paintBlock, paintProps, type Paint } from "./paint";
import type { Block, ChannelLook, Layout } from "./schema";

/** Under this width of the grid itself its blocks go one after another instead of to their places. */
const NARROW_PX = 720;

export function gridStyle(narrow: boolean): CSSProperties {
  return narrow
    ? // Two columns, or one where two would be too narrow to read, as on a phone.
      { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, max(210px, 34%)), 1fr))" }
    : { gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gridAutoRows: "minmax(56px, auto)" };
}

export function spotStyle(spot: Spot, narrow: boolean): CSSProperties {
  return narrow
    ? { gridColumn: spot.w > 6 ? "1 / -1" : "auto", minHeight: 56 }
    : { gridColumn: `${spot.x + 1} / span ${spot.w}`, gridRow: `${spot.y + 1} / span ${spot.h}` };
}

/** The colours of a block lying on the partner's background of the blocks, or right on the page (undefined: the viewer's own). */
export function paintOn(look: ChannelLook, page: Paint | undefined): (block: Block) => Paint {
  const behind = look.zone ? paint(look.zone, page?.under).under : page?.under;
  return (block) => paintBlock(block, look.theme, behind, page?.under, page?.vars["--color-signal"]);
}

/** The background behind all the blocks, when the partner chose one. Always an element, so that the grid inside stays the same one. */
export function Zone({ look, children }: { look: ChannelLook; children: ReactNode }) {
  const { background } = paint(look.zone);
  return (
    <div className={background && "rounded-3xl p-3"} style={{ background }}>
      {children}
    </div>
  );
}

/** The partner's blocks as viewers see them. `narrow` overrides what the grid's own width says. */
export function LayoutGrid({ layout, ctx, page, narrow: forced }: { layout: Layout; ctx: BlockContext; page?: Paint; narrow?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(false);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const measure = () => setMeasured(grid.clientWidth < NARROW_PX);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);
  const narrow = forced ?? measured;
  const paintOf = paintOn(layout, page);
  return (
    <Zone look={layout}>
      <div ref={ref} className="grid gap-3" style={gridStyle(narrow)}>
        {readingOrder(layout.blocks).map((block) => {
          const painted = paintOf(block);
          const { style, ...data } = paintProps(painted);
          return (
            <div key={block.id} data-block={block.id} {...data} className="min-w-0" style={{ ...style, ...spotStyle(block, narrow) }}>
              <PaintContext value={painted}>
                <BlockView block={block} ctx={ctx} />
              </PaintContext>
            </div>
          );
        })}
      </div>
    </Zone>
  );
}
