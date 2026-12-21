/** Height of one chat line in the fullscreen overlay; its size is measured in these. */
export const LINE_PX = 24;
/** Vertical padding inside the overlay. */
export const OVERLAY_PAD = 16;
/** Kept free between the overlay and the screen edge. */
const EDGE = 8;
const WIDTH = { min: 200, max: 900 } as const;
const LINES = { min: 3, max: 40 } as const;

export interface OverlayLayout {
  /** Position as fractions of the free space: 0 = left/top edge, 1 = right/bottom edge. */
  x: number;
  y: number;
  width: number;
  lines: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const heightFor = (lines: number) => lines * LINE_PX + OVERLAY_PAD;

/** Where the overlay sits in a `viewW`×`viewH` area; always fully on screen. */
export function placeOverlay(layout: OverlayLayout, viewW: number, viewH: number): Box {
  const width = Math.max(0, Math.min(layout.width, viewW - 2 * EDGE));
  const height = Math.max(0, Math.min(heightFor(layout.lines), viewH - 2 * EDGE));
  return {
    width,
    height,
    left: Math.round(EDGE + layout.x * Math.max(0, viewW - 2 * EDGE - width)),
    top: Math.round(EDGE + layout.y * Math.max(0, viewH - 2 * EDGE - height)),
  };
}

/** The layout after dragging a box placed at `start` by (dx, dy). */
export function moveOverlay(layout: OverlayLayout, start: Box, dx: number, dy: number, viewW: number, viewH: number): OverlayLayout {
  const freeX = viewW - 2 * EDGE - start.width;
  const freeY = viewH - 2 * EDGE - start.height;
  return {
    ...layout,
    x: freeX > 0 ? clamp((start.left + dx - EDGE) / freeX, 0, 1) : layout.x,
    y: freeY > 0 ? clamp((start.top + dy - EDGE) / freeY, 0, 1) : layout.y,
  };
}

/**
 * The layout after dragging a bottom corner: width and number of lines change,
 * the opposite side and the top edge stay where they were.
 */
export function resizeOverlay(start: Box, side: "left" | "right", dx: number, dy: number, viewW: number, viewH: number): OverlayLayout {
  const right = start.left + start.width;
  const maxW = side === "right" ? viewW - EDGE - start.left : right - EDGE;
  const width = Math.round(clamp(start.width + (side === "right" ? dx : -dx), WIDTH.min, Math.min(WIDTH.max, maxW)));
  const maxLines = Math.floor((viewH - EDGE - start.top - OVERLAY_PAD) / LINE_PX);
  const lines = clamp(
    Math.round((start.height + dy - OVERLAY_PAD) / LINE_PX),
    LINES.min,
    Math.max(LINES.min, Math.min(LINES.max, maxLines)),
  );
  const left = side === "right" ? start.left : right - width;
  const height = heightFor(lines);
  const freeX = viewW - 2 * EDGE - width;
  const freeY = viewH - 2 * EDGE - height;
  return {
    width,
    lines,
    x: freeX > 0 ? clamp((left - EDGE) / freeX, 0, 1) : 0,
    y: freeY > 0 ? clamp((start.top - EDGE) / freeY, 0, 1) : 0,
  };
}
