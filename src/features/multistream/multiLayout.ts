import type { CSSProperties } from "react";
import type { ChatDock, MultiLayout, Split } from "./multiStore";

export interface GridTrackLayout {
  style: CSSProperties;
  /** CSS grid placement for stream index `0..n-1`. */
  tiles: CSSProperties[];
  /** CSS grid placement for the docked chat panel, or null when chat is not in the grid. */
  chat: CSSProperties | null;
  /** The dock position actually rendered (falls back cleanly when stream count / layout doesn't support `between` or `tile`). */
  effectiveDock: ChatDock;
  /** Which inner resize seams between streams should be shown. */
  showColSeam: boolean;
  showRowSeam: boolean;
  /** Pixels a chat docked at the side takes from the streams, for placing the seams. */
  seamInset: SeamInset;
}

export interface SeamInset {
  left: number;
  right: number;
}

const NO_INSET: SeamInset = { left: 0, right: 0 };

/** The grid's padding and gap (`p-2`, `gap-2`), for placing the grips on the seams between the tiles. */
export const PAD_PX = 8;
export const GAP_PX = 8;

/** A share of the streams' part of the grid as a CSS position on the seam. */
export function seamAt(share: number, { left, right }: SeamInset = NO_INSET): string {
  return `calc(${left + PAD_PX + GAP_PX / 2}px + (100% - ${left + right + 2 * PAD_PX + GAP_PX}px) * ${share})`;
}

/** A pointer position in the grid back to a share: the inverse of `seamAt`. */
export function shareAt(offset: number, size: number, { left, right }: SeamInset = NO_INSET): number {
  return (offset - left - PAD_PX - GAP_PX / 2) / (size - left - right - 2 * PAD_PX - GAP_PX);
}

const two = (share: number) => `minmax(0,${share}fr) minmax(0,${1 - share}fr)`;

/**
 * Resolves the active chat dock for the current layout and stream count:
 * - `tile` requires 3 streams in `grid` (fills the 4th quadrant).
 * - `between` requires at least 2 streams.
 * Everything else falls back cleanly to `right`.
 */
export function effectiveChatDock(dock: ChatDock, layout: MultiLayout, n: number): ChatDock {
  if (dock === "tile") return layout === "grid" && n === 3 ? "tile" : "right";
  if (dock === "between") return n >= 2 ? "between" : "right";
  return dock;
}

/**
 * Computes one unified CSS Grid layout for all streams AND (when docked) the chat panel.
 * Keeping every stream tile in the same parent grid guarantees `<MultiPlayer>` never remounts
 * when the viewer drags the chat between `right`, `left`, `between` and `tile`.
 */
export function computeMultiGrid(
  layout: MultiLayout,
  n: number,
  dock: ChatDock,
  split: Split,
  chatWidth: number,
  showChat: boolean,
): GridTrackLayout {
  const effectiveDock = effectiveChatDock(dock, layout, n);
  const chatPx = `${chatWidth}px`;

  if (!showChat) {
    return baseStreamGrid(layout, n, split, effectiveDock);
  }

  // 4th quadrant of a 2×2 grid when watching 3 streams.
  if (effectiveDock === "tile" && layout === "grid" && n === 3) {
    return {
      style: { gridTemplateColumns: two(split.col), gridTemplateRows: two(split.row) },
      tiles: [
        { gridColumn: 1, gridRow: 1 },
        { gridColumn: 2, gridRow: 1 },
        { gridColumn: 1, gridRow: 2 },
      ],
      chat: { gridColumn: 2, gridRow: 2 },
      effectiveDock,
      showColSeam: true,
      showRowSeam: true,
      seamInset: NO_INSET,
    };
  }

  // Chat directly between streams.
  if (effectiveDock === "between" && n >= 2) {
    if (layout === "stack") {
      const restRows = n > 2 ? ` repeat(${n - 1}, minmax(0,1fr))` : " minmax(0,1fr)";
      const tiles: CSSProperties[] = [{ gridColumn: 1, gridRow: 1 }];
      for (let i = 1; i < n; i++) tiles.push({ gridColumn: 1, gridRow: i + 2 });
      return {
        style: {
          gridTemplateColumns: "minmax(0,1fr)",
          gridTemplateRows: `minmax(0,1fr) minmax(220px, 0.85fr)${restRows}`,
        },
        tiles,
        chat: { gridColumn: 1, gridRow: 2 },
        effectiveDock,
        showColSeam: false,
        showRowSeam: false,
        seamInset: NO_INSET,
      };
    }

    if (layout === "focus") {
      const rows = n - 1;
      const tiles: CSSProperties[] = [{ gridColumn: 1, gridRow: `1 / span ${rows}` }];
      for (let i = 1; i < n; i++) tiles.push({ gridColumn: 3, gridRow: i });
      return {
        style: {
          gridTemplateColumns: `minmax(0,${split.focusCol}fr) ${chatPx} minmax(0,${1 - split.focusCol}fr)`,
          gridTemplateRows: `repeat(${rows}, minmax(0,1fr))`,
        },
        tiles,
        chat: { gridColumn: 2, gridRow: `1 / span ${rows}` },
        effectiveDock,
        showColSeam: false,
        showRowSeam: false,
        seamInset: NO_INSET,
      };
    }

    // `grid` with 2..4 streams: left stream column | Chat | right stream column.
    if (n === 2) {
      return {
        style: {
          gridTemplateColumns: `minmax(0,${split.col}fr) ${chatPx} minmax(0,${1 - split.col}fr)`,
          gridTemplateRows: "minmax(0,1fr)",
        },
        tiles: [
          { gridColumn: 1, gridRow: 1 },
          { gridColumn: 3, gridRow: 1 },
        ],
        chat: { gridColumn: 2, gridRow: 1 },
        effectiveDock,
        showColSeam: false,
        showRowSeam: false,
        seamInset: NO_INSET,
      };
    }
    const tiles: CSSProperties[] = [
      { gridColumn: 1, gridRow: 1 },
      { gridColumn: 3, gridRow: 1 },
      { gridColumn: 1, gridRow: 2 },
    ];
    if (n >= 4) tiles.push({ gridColumn: 3, gridRow: 2 });
    return {
      style: {
        gridTemplateColumns: `minmax(0,${split.col}fr) ${chatPx} minmax(0,${1 - split.col}fr)`,
        gridTemplateRows: two(split.row),
      },
      tiles,
      chat: { gridColumn: 2, gridRow: "1 / span 2" },
      effectiveDock,
      showColSeam: false,
      showRowSeam: true,
      seamInset: NO_INSET,
    };
  }

  // `left` or `right`: outer chat column beside the normal stream layout.
  const base = baseStreamGrid(layout, n, split, effectiveDock);
  const streamCols = base.streamColCount;
  const streamRows = base.streamRowCount;
  const colShift = effectiveDock === "left" ? 1 : 0;
  const chatCol = effectiveDock === "left" ? 1 : streamCols + 1;

  const shiftedTiles = base.tiles.map((tile) => shiftColumn(tile, colShift));
  const baseCols = String(base.style.gridTemplateColumns ?? "minmax(0,1fr)");
  const gridTemplateColumns = effectiveDock === "left" ? `${chatPx} ${baseCols}` : `${baseCols} ${chatPx}`;

  return {
    style: { ...base.style, gridTemplateColumns },
    tiles: shiftedTiles,
    chat: { gridColumn: chatCol, gridRow: streamRows > 1 ? `1 / span ${streamRows}` : 1 },
    effectiveDock,
    showColSeam: base.showColSeam,
    showRowSeam: base.showRowSeam,
    seamInset: effectiveDock === "left" ? { left: chatWidth + GAP_PX, right: 0 } : { left: 0, right: chatWidth + GAP_PX },
  };
}

export interface BetweenResizeResult {
  chatWidth: number;
  splitShare: number;
}

const MIN_STREAM_PX = 180;

/**
 * Pixel-accurate edge resize for a chat docked between left and right stream columns (`[L] [C] [R]`).
 * Dragging the left edge moves ONLY the seam between Left Stream and Chat (Right Stream stays fixed).
 * Dragging the right edge moves ONLY the seam between Chat and Right Stream (Left Stream stays fixed).
 */
export function resizeBetweenEdge({
  edge,
  dx,
  leftPx,
  chatPx,
  rightPx,
  minChat,
  maxChat,
  minShare,
  maxShare,
}: {
  edge: "left" | "right";
  dx: number;
  leftPx: number;
  chatPx: number;
  rightPx: number;
  minChat: number;
  maxChat: number;
  minShare: number;
  maxShare: number;
}): BetweenResizeResult {
  const total = leftPx + chatPx + rightPx;
  const maxChatAllowed = Math.min(maxChat, Math.max(minChat, total - 2 * MIN_STREAM_PX));

  if (edge === "left") {
    const fixedRight = Math.max(MIN_STREAM_PX, rightPx);
    const maxLeft = Math.max(MIN_STREAM_PX, total - fixedRight - minChat);
    const minLeft = Math.max(MIN_STREAM_PX, total - fixedRight - maxChatAllowed);
    const nextLeft = Math.min(maxLeft, Math.max(minLeft, leftPx + dx));
    const nextChat = Math.round(Math.min(maxChatAllowed, Math.max(minChat, total - fixedRight - nextLeft)));
    const actualLeft = Math.max(MIN_STREAM_PX, total - fixedRight - nextChat);
    const share = Math.min(maxShare, Math.max(minShare, actualLeft / (actualLeft + fixedRight)));
    return { chatWidth: nextChat, splitShare: share };
  }

  const fixedLeft = Math.max(MIN_STREAM_PX, leftPx);
  const maxRight = Math.max(MIN_STREAM_PX, total - fixedLeft - minChat);
  const minRight = Math.max(MIN_STREAM_PX, total - fixedLeft - maxChatAllowed);
  const nextRight = Math.min(maxRight, Math.max(minRight, rightPx - dx));
  const nextChat = Math.round(Math.min(maxChatAllowed, Math.max(minChat, total - fixedLeft - nextRight)));
  const actualRight = Math.max(MIN_STREAM_PX, total - fixedLeft - nextChat);
  const share = Math.min(maxShare, Math.max(minShare, fixedLeft / (fixedLeft + actualRight)));
  return { chatWidth: nextChat, splitShare: share };
}

function shiftColumn(tile: CSSProperties, delta: number): CSSProperties {
  if (delta === 0) return tile;
  if (typeof tile.gridColumn === "number") return { ...tile, gridColumn: tile.gridColumn + delta };
  return tile;
}

function baseStreamGrid(
  layout: MultiLayout,
  n: number,
  split: Split,
  effectiveDock: ChatDock,
): GridTrackLayout & { streamColCount: number; streamRowCount: number } {
  if (layout === "stack") {
    const tiles: CSSProperties[] = Array.from({ length: n }, (_, i) => ({ gridColumn: 1, gridRow: i + 1 }));
    if (n <= 1) {
      return {
        style: { gridTemplateColumns: "minmax(0,1fr)", gridTemplateRows: "minmax(0,1fr)" },
        tiles,
        chat: null,
        effectiveDock,
        showColSeam: false,
        showRowSeam: false,
        seamInset: NO_INSET,
        streamColCount: 1,
        streamRowCount: 1,
      };
    }
    return {
      style: {
        gridTemplateColumns: "minmax(0,1fr)",
        gridTemplateRows: n === 2 ? two(split.row) : `repeat(${n}, minmax(0,1fr))`,
      },
      tiles,
      chat: null,
      effectiveDock,
      showColSeam: false,
      showRowSeam: n === 2,
      seamInset: NO_INSET,
      streamColCount: 1,
      streamRowCount: n,
    };
  }

  if (layout === "focus" && n >= 2) {
    const rows = n - 1;
    const tiles: CSSProperties[] = [{ gridColumn: 1, gridRow: `1 / span ${rows}` }];
    for (let i = 1; i < n; i++) tiles.push({ gridColumn: 2, gridRow: i });
    return {
      style: { gridTemplateColumns: two(split.focusCol), gridTemplateRows: `repeat(${rows}, minmax(0,1fr))` },
      tiles,
      chat: null,
      effectiveDock,
      showColSeam: true,
      showRowSeam: false,
      seamInset: NO_INSET,
      streamColCount: 2,
      streamRowCount: rows,
    };
  }

  if (n <= 1) {
    return {
      style: { gridTemplateColumns: "minmax(0,1fr)", gridTemplateRows: "minmax(0,1fr)" },
      tiles: [{ gridColumn: 1, gridRow: 1 }],
      chat: null,
      effectiveDock,
      showColSeam: false,
      showRowSeam: false,
      seamInset: NO_INSET,
      streamColCount: 1,
      streamRowCount: 1,
    };
  }

  if (n === 2) {
    return {
      style: { gridTemplateColumns: two(split.col), gridTemplateRows: "minmax(0,1fr)" },
      tiles: [
        { gridColumn: 1, gridRow: 1 },
        { gridColumn: 2, gridRow: 1 },
      ],
      chat: null,
      effectiveDock,
      showColSeam: true,
      showRowSeam: false,
      seamInset: NO_INSET,
      streamColCount: 2,
      streamRowCount: 1,
    };
  }

  const tiles: CSSProperties[] = [
    { gridColumn: 1, gridRow: 1 },
    { gridColumn: 2, gridRow: 1 },
    { gridColumn: 1, gridRow: 2 },
  ];
  if (n >= 4) tiles.push({ gridColumn: 2, gridRow: 2 });
  return {
    style: { gridTemplateColumns: two(split.col), gridTemplateRows: two(split.row) },
    tiles,
    chat: null,
    effectiveDock,
    showColSeam: true,
    showRowSeam: true,
    seamInset: NO_INSET,
    streamColCount: 2,
    streamRowCount: 2,
  };
}
