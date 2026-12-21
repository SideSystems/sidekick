import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "@/i18n";

/**
 * A section with its cards in one row that scrolls sideways: up to four fit, the next ones wait past the edge. The arrows beside its
 * header move it by a screenful and only show when there is something to move to.
 */
export function Carousel({ header, more, children }: { header: ReactNode; more?: ReactNode; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft <= 1;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    setEdges((was) => (was.start === start && was.end === end ? was : { start, end }));
  };
  // After every render too: the number of cards changes as streams start and end.
  useEffect(measure);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);

  const move = (way: 1 | -1) => {
    const el = scroller.current;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollBy({ left: way * el.clientWidth * 0.9, behavior: still ? "auto" : "smooth" });
  };

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex min-h-7 items-center justify-between gap-3">
        {header}
        <div className="flex items-center gap-1.5">
          {more}
          {!(edges.start && edges.end) && (
            <>
              <Arrow label={t("Scroll back")} disabled={edges.start} onClick={() => move(-1)}>
                <ChevronLeft className="size-4" />
              </Arrow>
              <Arrow label={t("Scroll on")} disabled={edges.end} onClick={() => move(1)}>
                <ChevronRight className="size-4" />
              </Arrow>
            </>
          )}
        </div>
      </div>
      {/* The padding leaves room for a card's lift and glow, which the scroller would cut off. */}
      <div
        ref={scroller}
        onScroll={measure}
        className="-m-3 grid snap-x scroll-px-3 auto-cols-[max(250px,calc((100%-60px)/4))] grid-flow-col gap-x-5 overflow-x-auto p-3 [scrollbar-width:none] *:min-w-0 *:snap-start"
      >
        {children}
      </div>
    </section>
  );
}

function Arrow({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-lg bg-raised text-paper transition-[background-color,opacity] duration-150 hover:bg-hover disabled:opacity-35"
    >
      {children}
    </button>
  );
}
