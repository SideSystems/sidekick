import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { BlockView } from "./BlockView";
import type { BlockContext } from "./blocks/parts";
import { readingOrder, type Spot } from "./grid";
import type { Layout } from "./schema";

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

/** The partner's blocks as viewers see them. `narrow` overrides what the grid's own width says. */
export function LayoutGrid({ layout, ctx, narrow: forced }: { layout: Layout; ctx: BlockContext; narrow?: boolean }) {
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
  return (
    <div ref={ref} className="grid gap-3" style={gridStyle(narrow)}>
      {readingOrder(layout.blocks).map((block) => (
        <div key={block.id} data-block={block.id} className="min-w-0" style={spotStyle(block, narrow)}>
          <BlockView block={block} ctx={ctx} />
        </div>
      ))}
    </div>
  );
}
