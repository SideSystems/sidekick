import "@/features/wrapped/wrapped.css";
import { useEffect, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { readPersisted, writePersisted } from "@/lib/persist";
import { EDITION_2026 } from "@/features/wrapped/editions";
import { t } from "@/i18n";

const STORAGE_KEY = "wrapped-welcome";

const useWrappedWelcome = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Where the announcement leads when it closes: the tip on hiding a channel (which goes on to the rest), or its preview. */
function next(preview: boolean): void {
  void import("./HideChannelTip").then((m) => (preview ? m.previewHideChannelTip() : m.offerHideChannelTip()));
}

/** After the release notes of the update that brought it: SideKick Wrapped is here, once. */
export async function offerWrappedWelcome(): Promise<void> {
  mountLazyOverlay("wrapped-welcome", WrappedWelcome);
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useWrappedWelcome.setState({ open: true, preview: false });
}

/** Opens the announcement to see how it looks; remembers nothing. */
export function previewWrappedWelcome(): void {
  mountLazyOverlay("wrapped-welcome", WrappedWelcome);
  useWrappedWelcome.setState({ open: true, preview: true });
}

function close(openWrapped: boolean): void {
  const { preview } = useWrappedWelcome.getState();
  useWrappedWelcome.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (openWrapped) window.location.hash = "/wrapped";
  // Opening Wrapped takes over the screen: the other tips wait for the next update rather than covering the story.
  else next(preview);
}

const A = EDITION_2026.accents;
const COLORS = [A.lime, A.pink, A.blue, A.orange, A.yellow, A.purple, A.teal];

/** Confetti pieces: a fixed scatter (the same every time), each with its own lane, colour, size, delay and speed. */
const CONFETTI = Array.from({ length: 34 }, (_, i) => {
  const r = (n: number) => Math.abs(Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1;
  return {
    left: r(1) * 100,
    color: COLORS[i % COLORS.length]!,
    w: 6 + r(2) * 8,
    h: 10 + r(3) * 10,
    delay: -r(4) * 4,
    duration: 2.6 + r(5) * 2.4,
    spin: (r(6) > 0.5 ? 1 : -1) * (360 + r(7) * 540),
    round: r(8) > 0.7,
  };
});

/** The big shapes around the title, popping in one after another and then drifting. */
const SHAPES: Array<{ cls: string; box: CSSProperties; paint: CSSProperties; delay: number }> = [
  { cls: "wr-burst wr-spin", box: { left: "-6%", top: "8%", width: 130, height: 130 }, paint: { background: A.pink }, delay: 0.15 },
  { cls: "wr-blob", box: { right: "-8%", top: "-14%", width: 170, height: 170 }, paint: { background: A.blue }, delay: 0.25 },
  { cls: "wr-spark wr-float", box: { right: "12%", bottom: "6%", width: 64, height: 64 }, paint: { background: A.yellow }, delay: 0.4 },
  {
    cls: "wr-spinr",
    box: { left: "18%", bottom: "-18%", width: 110, height: 110 },
    paint: { borderRadius: "50%", border: `16px solid ${A.orange}` },
    delay: 0.32,
  },
  { cls: "wr-spark wr-spin", box: { left: "40%", top: "6%", width: 30, height: 30 }, paint: { background: A.teal }, delay: 0.5 },
];

/** SideKick Wrapped announced as a celebration: confetti, the edition's shapes and the year counting up. */
export function WrappedWelcome() {
  const open = useWrappedWelcome((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const year = new Date().getFullYear();
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("SideKick Wrapped is here")}
      onClick={() => close(false)}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/80 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative w-[560px] max-w-[94vw] overflow-hidden rounded-[28px] text-[#f4f4f0] shadow-[0_40px_160px_-20px_color-mix(in_srgb,var(--color-signal)_35%,transparent),0_0_0_1px_rgb(255_255_255/0.08)] motion-safe:animate-[pop-in_520ms_var(--ease-out-quick)]"
        style={{ background: "#121212" }}
      >
        <div className="relative h-[300px] overflow-hidden" style={{ background: A.lime }} aria-hidden>
          {SHAPES.map((s, i) => (
            <div key={i} className="wr-pop absolute" style={{ ...s.box, animationDelay: `${s.delay}s` }}>
              <div className={`${s.cls} size-full`} style={s.paint} />
            </div>
          ))}
          {CONFETTI.map((c, i) => (
            <span
              key={i}
              className="wr-confetti absolute top-0"
              style={
                {
                  left: `${c.left}%`,
                  width: c.w,
                  height: c.round ? c.w : c.h,
                  borderRadius: c.round ? "50%" : 2,
                  background: c.color,
                  animationDelay: `${c.delay}s`,
                  animationDuration: `${c.duration}s`,
                  "--wr-spin": `${c.spin}deg`,
                } as CSSProperties
              }
            />
          ))}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-[#141414]">
            <div className="wr-mono wr-fade text-[11px] font-bold tracking-[.4em]" style={{ animationDelay: "0.2s" }}>
              SIDEKICK
            </div>
            <div className="wr-x wr-stretch mt-1 text-[70px]" style={{ animationDelay: "0.3s" }}>
              WRAPPED
            </div>
            <div
              className="wr-x wr-count mt-1 rounded-full px-5 pt-2 pb-1 text-[46px]"
              style={{ "--wr-n": year, background: "#141414", color: A.lime, animationDelay: "0.6s" } as CSSProperties}
            />
          </div>
        </div>
        <div className="p-7">
          <h2 className="wr-x wr-fade text-[40px]" style={{ animationDelay: "0.7s" }}>
            {t("Your year is wrapped")}
          </h2>
          <p className="wr-fade mt-3 text-[0.9375rem] leading-relaxed text-[#f4f4f0]/75" style={{ animationDelay: "0.8s" }}>
            {t(
              "Your oldest follows, your subs, the emotes you sent most and the kind of viewer you are, as stories. At the end, save your card to SidePicker and show it off.",
            )}
          </p>
          <div className="wr-fade mt-6 flex items-center justify-end gap-3" style={{ animationDelay: "0.9s" }}>
            <button
              type="button"
              onClick={() => close(false)}
              className="wr-btn h-11 rounded-full px-5 text-sm font-bold text-[#f4f4f0]/70 hover:text-[#f4f4f0]"
            >
              {t("Later")}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => close(true)}
              className="wr-btn h-11 rounded-full px-6 text-sm font-bold"
              style={{ background: A.lime, color: "#141414" }}
            >
              {t("Open my Wrapped")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
