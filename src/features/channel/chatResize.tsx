import { useRef, useState, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { CHAT_WIDTH_RANGE, DEFAULT_CHAT_WIDTH, updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

function clampWidth(width: number): number {
  return Math.min(CHAT_WIDTH_RANGE.max, Math.max(CHAT_WIDTH_RANGE.min, Math.round(width)));
}

/**
 * The chat's width (the saved setting, or the drag in progress) and the grip on its edge. The grip is a `peer`
 * and must sit before the chat's card inside a `group/chat` wrapper, which is how its hover lights the card's outline.
 */
export function useChatResize() {
  const savedWidth = useSettings((s) => s.chatWidth);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const width = dragWidth ?? savedWidth;
  const dragging = dragWidth !== null;

  const onPointerUp = () => {
    if (drag.current && dragWidth !== null) updateSettings({ chatWidth: dragWidth });
    drag.current = null;
    setDragWidth(null);
  };

  const grip = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Resize chat")}
      title={t("Drag to resize · double-click to reset")}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: width };
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        if (drag.current) setDragWidth(clampWidth(drag.current.startWidth + drag.current.startX - event.clientX));
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => updateSettings({ chatWidth: DEFAULT_CHAT_WIDTH })}
      className={cn(
        "peer group absolute inset-y-0 -left-3 z-10 flex w-4 items-center justify-center",
        dragging ? "cursor-grabbing" : "cursor-grab",
      )}
    >
      <span
        className={cn(
          "h-10 w-1 rounded-full bg-white/15 opacity-0 transition-[height,background-color,opacity] duration-300 ease-out-quick",
          "group-hover/chat:opacity-100 group-hover:h-16 group-hover:bg-signal",
          dragging && "h-16 bg-signal opacity-100",
        )}
      />
    </div>
  );

  return { width, dragging, grip };
}
