import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The thumb never gets shorter than this, so it stays easy to grab on long pages. */
const MIN_THUMB_PX = 32;
/** How long the thumb stays after scrolling stops. */
const HIDE_AFTER_MS = 900;

/**
 * The floating content surface used by every page except the stream view. The rounded outer box clips; the page scrolls in
 * an inner box with the system scrollbar hidden, and a thin thumb floats over the content instead, so the page (Home's
 * wallpaper too) runs right to the rounded edge with nothing squaring it off.
 */
export function Panel({
  children,
  className,
  onScroll,
}: {
  children: ReactNode;
  className?: string;
  /** Told how far the page is scrolled, as it scrolls. */
  onScroll?: (scrollTop: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const metrics = useRef<{ top: number; height: number } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef<{ startY: number; startTop: number } | null>(null);

  const measure = () => {
    const el = scroller.current;
    const thumb = thumbRef.current;
    if (!el || !thumb) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 1) {
      metrics.current = null;
      thumb.style.display = "none";
      return;
    }
    const height = Math.max(MIN_THUMB_PX, (clientHeight / scrollHeight) * clientHeight);
    const top = (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - height);
    metrics.current = { top, height };
    thumb.style.display = "";
    thumb.style.height = `${height}px`;
    thumb.style.transform = `translate3d(0,${top}px,0)`;
  };

  const flash = () => {
    const thumb = thumbRef.current;
    if (thumb) thumb.dataset.active = "true";
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!drag.current && thumbRef.current) delete thumbRef.current.dataset.active;
    }, HIDE_AFTER_MS);
  };

  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (scroller.current) observer.observe(scroller.current);
    if (content.current) observer.observe(content.current);
    return () => {
      observer.disconnect();
      clearTimeout(hideTimer.current);
    };
  }, []);

  const onThumbDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!metrics.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startTop: metrics.current.top };
  };
  const onThumbMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    const current = metrics.current;
    if (!drag.current || !el || !current) return;
    const track = el.clientHeight - current.height;
    const top = Math.min(track, Math.max(0, drag.current.startTop + event.clientY - drag.current.startY));
    el.scrollTop = (top / track) * (el.scrollHeight - el.clientHeight);
  };
  const onThumbUp = () => {
    drag.current = null;
    flash();
  };

  return (
    <div
      className={cn(
        "group/panel relative h-full overflow-hidden rounded-2xl bg-panel shadow-[0_12px_40px_-12px_rgb(0_0_0/0.6),inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-white/[0.05] [[data-bp]_&]:bg-transparent [[data-bp]_&]:shadow-none [[data-bp]_&]:ring-0",
        className,
      )}
    >
      <div
        ref={scroller}
        onScroll={(event) => {
          onScroll?.(event.currentTarget.scrollTop);
          measure();
          flash();
        }}
        className="h-full overflow-y-auto [scrollbar-width:none]"
      >
        <div ref={content}>{children}</div>
      </div>
      <div
        ref={thumbRef}
        aria-hidden
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={onThumbUp}
        onPointerCancel={onThumbUp}
        style={{ display: "none" }}
        className="absolute top-0 right-1 w-1.5 rounded-full bg-white/25 opacity-0 transition-[opacity,width,background-color] duration-200 hover:w-2 hover:bg-white/45 group-hover/panel:opacity-100 data-[active=true]:opacity-100"
      />
    </div>
  );
}
