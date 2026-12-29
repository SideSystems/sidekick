import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, TriangleAlert, X } from "lucide-react";
import { t, tn } from "@/i18n";
import { useCtrlvMove } from "./moveCtrlv";

const SHOWN_MS = 8000;

/** Where the SidePicker button of the message box is, from the right and bottom edge; `null` when no message box shows. */
function buttonPlace(): { right: number; bottom: number } | null {
  const box = [...document.querySelectorAll("[data-sidepicker-toggle]")].map((b) => b.getBoundingClientRect()).find((r) => r.width > 0);
  return box ? { right: window.innerWidth - (box.left + box.width / 2), bottom: window.innerHeight - box.top } : null;
}

/** Says how the move from ctrlv.cz went once it is over: over the SidePicker button, else at the bottom centre. */
export function MoveToast() {
  const result = useCtrlvMove((s) => s.result);
  const [place, setPlace] = useState<ReturnType<typeof buttonPlace>>(null);
  const [host, setHost] = useState<Element | null>(() => document.fullscreenElement);
  const close = () => useCtrlvMove.setState({ result: null });
  useLayoutEffect(() => {
    if (!result) return;
    const update = () => setPlace(buttonPlace());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [result]);
  useEffect(() => {
    const onChange = () => setHost(document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(close, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [result]);
  if (!result) return null;

  const { moved, left } = result;
  // The arrow sits 24px from the right edge of the card.
  const right = place && Math.max(8, place.right - 24);
  return createPortal(
    <div
      style={place ? { right: right!, bottom: place.bottom + 12 } : undefined}
      className={place ? "fixed z-[70]" : "fixed inset-x-0 bottom-8 z-[70] mx-auto w-fit"}
    >
      <div
        role="status"
        className="relative flex max-w-80 items-center gap-3 rounded-xl border border-seam-strong bg-raised py-3 pr-2.5 pl-3.5 shadow-[var(--shadow-pop)] motion-safe:animate-[limit-toast-in_480ms_cubic-bezier(0.34,1.4,0.64,1)]"
      >
        {left === 0 ? (
          <Check className="size-5 shrink-0 text-signal" strokeWidth={2.5} />
        ) : (
          <TriangleAlert className="size-5 shrink-0 text-fog" />
        )}
        <div className="min-w-0">
          <p className="text-[0.8125rem] font-semibold text-paper">{left === 0 ? t("Pictures moved") : t("Not everything was moved")}</p>
          <p className="text-xs text-fog">
            {tn(moved, "{count} picture is now on kappalol.com.", "{count} pictures are now on kappalol.com.")}
            {left > 0 && ` ${tn(left, "{count} stayed on ctrlv.cz.", "{count} stayed on ctrlv.cz.")}`}
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label={t("Close")}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-fog transition-colors hover:bg-hover hover:text-paper"
        >
          <X className="size-4" />
        </button>
        {place && (
          <span
            aria-hidden
            style={{ right: place.right - right! - 5 }}
            className="absolute -bottom-[6px] size-2.5 rotate-45 border-r border-b border-seam-strong bg-raised"
          />
        )}
      </div>
    </div>,
    host ?? document.body,
  );
}
