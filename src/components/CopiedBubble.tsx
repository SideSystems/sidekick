import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { create } from "zustand";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

/** How long the "Copied" bubble stays; its fade in index.css is timed to it. */
export const COPIED_MS = 1100;

interface Place {
  x: number;
  y: number;
  /** Which side of the point the bubble is on. */
  side?: "top" | "right" | "bottom";
}

const SIDES = {
  top: { translate: "-50% calc(-100% - 12px)", arrow: "-bottom-1 left-1/2 -translate-x-1/2" },
  right: { translate: "10px -50%", arrow: "top-1/2 -left-1 -translate-y-1/2" },
  bottom: { translate: "-50% 10px", arrow: "-top-1 left-1/2 -translate-x-1/2" },
};

/** "Copied" beside a point, in the look of the app's tooltips. */
export function CopiedBubble({ x, y, side = "top", failed = false }: Place & { failed?: boolean }) {
  const Icon = failed ? X : Check;
  return createPortal(
    <div
      role="status"
      style={{ left: x, top: y, translate: SIDES[side].translate }}
      className="copied-bubble pointer-events-none fixed z-[100] flex items-center gap-1 rounded-lg bg-paper px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-ink shadow-[0_4px_16px_rgb(0_0_0/0.4)]"
    >
      <Icon className="size-3.5" strokeWidth={2.5} />
      {failed ? t("The link could not be copied") : t("Copied")}
      <span aria-hidden className={cn("absolute size-[9px] rotate-45 rounded-[1.5px] bg-paper", SIDES[side].arrow)} />
    </div>,
    document.fullscreenElement ?? document.body,
  );
}

const useCopiedLink = create<{ last: (Place & { id: number; failed: boolean }) | null }>(() => ({ last: null }));
let nextId = 1;

/** Copies a link, once it is known, and says so beside what it belongs to (a channel's picture, a panel): the menu it was picked in is gone by then. */
export function copyLink(url: string | Promise<string>, of: Element, side: "right" | "bottom"): void {
  const box = of.getBoundingClientRect();
  const at: Place =
    side === "right" ? { x: box.right, y: box.top + box.height / 2, side } : { x: box.left + box.width / 2, y: box.bottom, side };
  const say = (failed: boolean) => useCopiedLink.setState({ last: { ...at, id: nextId++, failed } });
  Promise.resolve(url)
    .then((text) => navigator.clipboard.writeText(text))
    .then(
      () => say(false),
      () => say(true),
    );
}

/** The bubble of the last `copyLink`, mounted once for the app. */
export function CopiedLinkBubble() {
  const last = useCopiedLink((s) => s.last);
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => useCopiedLink.setState({ last: null }), COPIED_MS);
    return () => clearTimeout(timer);
  }, [last]);
  // Keyed: copying again while it is up plays it from the start.
  return last && <CopiedBubble key={last.id} x={last.x} y={last.y} side={last.side} failed={last.failed} />;
}
