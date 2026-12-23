import { useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import { useUi } from "@/app/ui";
import { cn } from "@/lib/cn";
import { CHAT_SHARE_RANGE, CHAT_WIDTH_RANGE, DEFAULT_CHAT_WIDTH, updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

const clamp = (value: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, value));

/** The gutters at the sides of the video and the gap above the chat, outside the theatre. */
const GUTTERS_PX = 24;
const GAP_PX = 12;
/** The most of the window's width the chat beside the video takes: a width chosen in a big window must not crowd out the video in a small one. */
const MAX_WIDTH_VW = 36;
/** The chat's least part of the height until it is dragged: a wide window leaves almost nothing under a full-width video. */
const MIN_DEFAULT_CQH = 35;

const portrait = window.matchMedia("(orientation: portrait)");
const onOrientation = (notify: () => void) => {
  portrait.addEventListener("change", notify);
  return () => portrait.removeEventListener("change", notify);
};

/** Whether the chat sits under the video: chosen in Settings, or by itself in a window taller than wide. Never in Big Picture. */
export function useChatBelow(): boolean {
  const place = useSettings((s) => s.chatPlace);
  const bigPicture = useUi((s) => s.bigPicture);
  const tall = useSyncExternalStore(onOrientation, () => portrait.matches);
  return !bigPicture && (place === "below" || (place === "auto" && tall));
}

/** For the element around the video and the chat: a column that the chat's height is measured against (see `chatHeight`). */
export const CHAT_BELOW_PAGE = "flex-col [container-type:size]";

/**
 * The chat's height under the video. Until it is dragged (`share` null) the video, with `infoRow` px of details under it, gets the full
 * width and the chat the rest. In the theatre a video that already has the full width gives what is left over to the chat.
 */
export function chatHeight(share: number | null, theater: boolean, infoRow: number): string {
  const rest = theater ? "100cqh - 56.25cqw" : `100cqh - (100cqw - ${GUTTERS_PX}px) * 0.5625 - ${infoRow + GAP_PX}px`;
  if (share === null) return `max(${MIN_DEFAULT_CQH}cqh, ${rest})`;
  const chosen = `${share * 100}cqh`;
  return theater ? `max(${chosen}, ${rest})` : chosen;
}

/**
 * The chat's size (the saved setting, or the drag in progress) and the grip on its edge: its width beside the video, its height under
 * it. The grip is a `peer` and must sit before the chat's card inside a `group/chat` wrapper, which is how its hover lights the card's
 * outline; the wrapper must be a child of the page's element (CHAT_BELOW_PAGE).
 */
export function useChatResize({ theater, infoRow = 96 }: { theater: boolean; infoRow?: number }) {
  const below = useChatBelow();
  const savedWidth = useSettings((s) => s.chatWidth);
  const savedShare = useSettings((s) => s.chatShare);
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<{ start: number; size: number; page: number } | null>(null);
  const dragging = dragged !== null;
  const style: CSSProperties = below
    ? { height: chatHeight(dragged ?? savedShare, theater, infoRow) }
    : { width: `max(${CHAT_WIDTH_RANGE.min}px, min(${dragged ?? savedWidth}px, ${MAX_WIDTH_VW}vw))` };

  const onPointerUp = () => {
    if (drag.current && dragged !== null) updateSettings(below ? { chatShare: dragged } : { chatWidth: dragged });
    drag.current = null;
    setDragged(null);
  };

  const grip = (
    <div
      role="separator"
      aria-orientation={below ? "horizontal" : "vertical"}
      aria-label={t("Resize chat")}
      title={t("Drag to resize · double-click to reset")}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        const chat = event.currentTarget.parentElement;
        if (!chat?.parentElement) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = below
          ? { start: event.clientY, size: chat.clientHeight, page: chat.parentElement.clientHeight }
          : { start: event.clientX, size: chat.clientWidth, page: 1 };
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        const from = drag.current;
        if (!from) return;
        const size = (from.size + from.start - (below ? event.clientY : event.clientX)) / from.page;
        setDragged(below ? clamp(size, CHAT_SHARE_RANGE) : Math.round(clamp(size, CHAT_WIDTH_RANGE)));
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => updateSettings(below ? { chatShare: null } : { chatWidth: DEFAULT_CHAT_WIDTH })}
      className={cn(
        "peer group absolute z-10 flex items-center justify-center",
        below ? "inset-x-0 -top-3 h-4" : "inset-y-0 -left-3 w-4",
        dragging ? "cursor-grabbing" : "cursor-grab",
      )}
    >
      <span
        className={cn(
          "rounded-full bg-white/15 opacity-0 transition-[width,height,background-color,opacity] duration-300 ease-out-quick",
          "group-hover/chat:opacity-100 group-hover:bg-signal",
          below ? "h-1 w-10 group-hover:w-16" : "h-10 w-1 group-hover:h-16",
          dragging && (below ? "w-16 bg-signal opacity-100" : "h-16 bg-signal opacity-100"),
        )}
      />
    </div>
  );

  return { style, dragging, grip, below };
}
