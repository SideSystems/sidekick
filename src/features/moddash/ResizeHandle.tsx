import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { cn } from "@/lib/cn";
import type { Direction, LayoutNode } from "./layoutTree";
import { resizeFrom, useModDashLayout } from "./modDashLayout";
import { t } from "@/i18n";

const KEY_SHARE = 0.02;

/**
 * The bar between two neighbours of a split. Dragging it moves the edge between them: each move is measured from where the drag began,
 * against the size of the split's container. Arrow keys move it in small steps.
 */
export function SplitHandle({
  dir,
  path,
  index,
  containerRef,
  label,
}: {
  dir: Direction;
  /** Where the split is in the layout, as the position of each child down from the root. */
  path: readonly number[];
  /** The handle sits between child `index` and the next one. */
  index: number;
  containerRef: RefObject<HTMLDivElement | null>;
  label: string;
}) {
  const drag = useRef<{ start: LayoutNode; from: number; size: number } | null>(null);
  const row = dir === "row";

  const shareOf = (event: PointerEvent<HTMLDivElement>): number => {
    const d = drag.current as NonNullable<typeof drag.current>;
    return ((row ? event.clientX : event.clientY) - d.from) / d.size;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const start = useModDashLayout.getState().layout;
    const box = containerRef.current?.getBoundingClientRect();
    if (event.button !== 0 || !start || !box) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start, from: row ? event.clientX : event.clientY, size: Math.max(1, row ? box.width : box.height) };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) resizeFrom(drag.current.start, path, index, shareOf(event), drag.current.size, false);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    resizeFrom(drag.current.start, path, index, shareOf(event), drag.current.size, true);
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === (row ? "ArrowLeft" : "ArrowUp") ? -KEY_SHARE : event.key === (row ? "ArrowRight" : "ArrowDown") ? KEY_SHARE : 0;
    const layout = useModDashLayout.getState().layout;
    if (step === 0 || !layout) return;
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault();
    resizeFrom(layout, path, index, step, Math.max(1, row ? box.width : box.height), true);
  };

  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={label}
      tabIndex={0}
      title={t("Drag to resize")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className={cn(
        "group relative z-10 flex shrink-0 touch-none items-center justify-center outline-none",
        row ? "w-2 cursor-col-resize self-stretch" : "h-2 cursor-row-resize",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "rounded-full bg-transparent transition-colors group-hover:bg-seam-strong group-focus-visible:bg-signal group-active:bg-signal",
          row ? "h-full w-0.5" : "h-0.5 w-full",
        )}
      />
    </div>
  );
}
