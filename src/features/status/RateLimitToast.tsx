import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { watchRateLimits } from "./rateLimitWaits";
import { t } from "@/i18n";

/** How long the green tick stays before the toast leaves. */
const DONE_MS = 1100;
/** Length of the leaving animation (limit-toast-out in index.css). */
const EXIT_MS = 240;

type Toast = { loaded: boolean; leaving: boolean };

/**
 * A toast at the bottom centre while Kick rate-limits the app (fast channel switching): a spinner, then a green
 * tick once what waited has loaded. Driven by the query cache, so every query that retries a 429 shows it.
 */
export function RateLimitToast() {
  const client = useQueryClient();
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(
    () =>
      watchRateLimits(client.getQueryCache(), (state) =>
        setToast((s) =>
          state === "limited"
            ? s && !s.loaded && !s.leaving
              ? s
              : { loaded: false, leaving: false }
            : s && { loaded: state === "loaded", leaving: state === "gone" },
        ),
      ),
    [client],
  );

  useEffect(() => {
    if (!toast || (!toast.loaded && !toast.leaving)) return;
    const timer = toast.leaving
      ? setTimeout(() => setToast(null), EXIT_MS)
      : setTimeout(() => setToast((s) => s && { ...s, leaving: true }), DONE_MS);
    return () => clearTimeout(timer);
  }, [toast?.loaded, toast?.leaving]);

  if (!toast) return null;
  const { loaded, leaving } = toast;

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-8 z-[70] flex justify-center">
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "flex items-center gap-3.5 rounded-2xl bg-raised/95 py-3.5 pr-5 pl-4 shadow-2xl ring-1 ring-white/[0.08] backdrop-blur-md",
          leaving
            ? "motion-safe:animate-[limit-toast-out_240ms_cubic-bezier(0.4,0,1,1)_forwards]"
            : "motion-safe:animate-[limit-toast-in_480ms_cubic-bezier(0.34,1.4,0.64,1)]",
        )}
      >
        <SpinnerTick loaded={loaded} />
        <div className="grid text-left">
          {/* Both texts share one cell and cross-fade, so the card keeps its size. */}
          <Lines show={!loaded} title={t("Kick is limiting requests")} detail={t("Loading in a moment…")} />
          <Lines show={loaded} title={t("Loaded")} detail={t("Back to normal")} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Lines({ show, title, detail }: { show: boolean; title: string; detail: string }) {
  return (
    <div
      aria-hidden={!show}
      className={cn(
        "col-start-1 row-start-1 transition-[opacity,translate] duration-300 ease-out-quick",
        show ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0",
      )}
    >
      <p className="text-[0.8125rem] font-semibold text-paper">{title}</p>
      <p className="text-xs text-fog">{detail}</p>
    </div>
  );
}

/** A spinning arc that closes into a full green ring and draws a tick inside. */
function SpinnerTick({ loaded }: { loaded: boolean }) {
  return (
    <span
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-300",
        loaded ? "bg-[#53fc18]/15 text-[#53fc18] motion-safe:animate-[limit-tick-pop_420ms_cubic-bezier(0.34,1.56,0.64,1)]" : "text-mist",
      )}
    >
      {/* The whole picture turns, not the arc in it: a part of an SVG would be painted anew on every frame. */}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn("size-8", !loaded && "motion-safe:animate-spin")}
      >
        <circle cx="12" cy="12" r="10" strokeWidth="2" className="stroke-white/10" />
        <circle
          cx="12"
          cy="12"
          r="10"
          strokeWidth="2"
          pathLength={100}
          stroke="currentColor"
          strokeDasharray={loaded ? "100 100" : "28 100"}
          className="transition-[stroke-dasharray] duration-300 ease-out-quick"
        />
        <path
          d="M7.5 12.5l3 3 6-6.5"
          strokeWidth="2.25"
          pathLength={1}
          stroke="currentColor"
          strokeDasharray="1"
          strokeDashoffset={loaded ? 0 : 1}
          className="transition-[stroke-dashoffset] delay-200 duration-300 ease-out-quick"
        />
      </svg>
    </span>
  );
}
