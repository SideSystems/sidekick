import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from "react";
import { parseChannelKey, type Platform } from "@/lib/channelKey";
import { EmoteCatalogContext } from "@/features/emotes/useEmoteCatalog";
import { DEFAULT_OVERLAY_LAYOUT, updateSettings, useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import type { ChatBuffer } from "./chatBuffer";
import { useRowHighlights } from "./rowHighlights";
import { ChatMessageRow } from "./ChatMessageRow";
import { useLiveChat } from "./liveChat";
import { SubscriberBadgesContext } from "./RoleBadges";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { moveOverlay, placeOverlay, resizeOverlay, type Box, type OverlayLayout } from "./overlayLayout";
import { t } from "@/i18n";

/** Rows kept in the overlay; older ones are out of view anyway. */
const OVERLAY_MAX = 40;
const NO_SUBSCRIBER_BADGES: never[] = [];

/**
 * Chat over the video while the player is fullscreen. Read-only, movable by
 * its top bar and resizable from the bottom corners; the layout persists.
 */
export function FullscreenChat({ slug }: { slug: string }) {
  const liveSlug = useLiveChat((s) => s.slug);
  const buffer = useLiveChat((s) => s.buffer);
  const catalog = useLiveChat((s) => s.catalog);
  const subscriberBadges = useWebChannel(slug).data?.subscriberBadges;
  if (liveSlug !== slug || !buffer || !catalog) return null;
  return (
    <EmoteCatalogContext.Provider value={catalog}>
      <SubscriberBadgesContext.Provider value={subscriberBadges ?? NO_SUBSCRIBER_BADGES}>
        <Overlay buffer={buffer} platform={parseChannelKey(slug).platform} />
      </SubscriberBadgesContext.Provider>
    </EmoteCatalogContext.Provider>
  );
}

function Overlay({ buffer, platform }: { buffer: ChatBuffer; platform: Platform }) {
  const messages = useSyncExternalStore(buffer.subscribe, () => buffer.getSnapshot().messages);
  const words = useLiveChat((s) => s.catalog?.words);
  const highlights = useRowHighlights();
  const opacity = useSettings((s) => s.fullscreenChatOpacity);
  const savedLayout = useSettings((s) => s.fullscreenChatLayout);
  const [dragLayout, setDragLayout] = useState<OverlayLayout | null>(null);
  const layout = dragLayout ?? savedLayout;
  const view = useParentSize(useRef<HTMLDivElement>(null));
  const box = placeOverlay(layout, view.size.width, view.size.height);
  const recent = messages.slice(-OVERLAY_MAX);

  const drag = useRef<{ x: number; y: number; start: Box; apply(dx: number, dy: number): OverlayLayout } | null>(null);
  const beginDrag = (event: PointerEvent<HTMLElement>, apply: (start: Box, dx: number, dy: number) => OverlayLayout) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = box;
    drag.current = { x: event.clientX, y: event.clientY, start, apply: (dx, dy) => apply(start, dx, dy) };
  };
  const onDragMove = (event: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    setDragLayout(drag.current.apply(event.clientX - drag.current.x, event.clientY - drag.current.y));
  };
  const endDrag = () => {
    if (drag.current && dragLayout) updateSettings({ fullscreenChatLayout: dragLayout });
    drag.current = null;
    setDragLayout(null);
  };
  const handlers = { onPointerMove: onDragMove, onPointerUp: endDrag, onPointerCancel: endDrag };
  const { width: viewW, height: viewH } = view.size;

  return (
    <div ref={view.ref} className="pointer-events-none absolute inset-0 z-20">
      {viewW > 0 && words && (
        <div
          aria-label={t("Chat overlay")}
          role="log"
          className={cn(
            "group/overlay pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl text-[0.8125rem] text-paper",
            "[text-shadow:0_1px_2px_rgb(0_0_0/0.9)] [&_[data-selectable]]:px-3 [&_[data-selectable]]:py-0.5",
            dragLayout && "select-none",
          )}
          style={{ ...box, backgroundColor: `rgb(0 0 0 / ${opacity})`, lineHeight: 1.5 }}
        >
          <div
            title={t("Drag to move · double-click to reset")}
            onPointerDown={(e) => beginDrag(e, (start, dx, dy) => moveOverlay(layout, start, dx, dy, viewW, viewH))}
            onDoubleClick={() => updateSettings({ fullscreenChatLayout: DEFAULT_OVERLAY_LAYOUT })}
            {...handlers}
            className="absolute inset-x-0 top-0 z-10 flex h-4 cursor-move justify-center pt-1.5 opacity-0 transition-opacity group-hover/overlay:opacity-100"
          >
            <span className="h-1 w-10 rounded-full bg-white/50" />
          </div>
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden py-2 [mask-image:linear-gradient(to_bottom,transparent,black_24px)] [[data-platform=linux]_&]:[mask-image:none]">
            {recent.map((message) => (
              <ChatMessageRow
                key={message.id}
                platform={platform}
                message={message}
                showTimestamp={false}
                words={words}
                highlights={highlights}
              />
            ))}
          </div>
          {(["left", "right"] as const).map((side) => (
            <div
              key={side}
              title={t("Resize")}
              onPointerDown={(e) => beginDrag(e, (start, dx, dy) => resizeOverlay(start, side, dx, dy, viewW, viewH))}
              {...handlers}
              className={cn(
                "absolute bottom-0 z-10 size-4 opacity-0 transition-opacity group-hover/overlay:opacity-100",
                side === "left" ? "left-0 cursor-nesw-resize" : "right-0 cursor-nwse-resize",
              )}
            >
              <span
                className={cn(
                  "absolute bottom-1 size-2 border-white/60",
                  side === "left" ? "left-1 border-b-2 border-l-2" : "right-1 border-r-2 border-b-2",
                )}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Size of the element `ref` points to, kept current. */
function useParentSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return { ref, size };
}
