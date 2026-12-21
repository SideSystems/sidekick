import { useEffect } from "react";
import { useActs } from "@/features/wizard/useActs";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { MousePointer2, Plus } from "lucide-react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { readPersisted, writePersisted } from "@/lib/persist";
import { t } from "@/i18n";

const STORAGE_KEY = "multi-drag-tip";

/** `alone`: played from Settings, Tips; it leads to nothing after it. */
const useMultiDragTip = create<{ open: boolean; preview: boolean; alone?: boolean }>(() => ({ open: false, preview: false }));

/** Where the tip leads when it closes: the Doomsday announcement (which goes on to the Big Picture offer), or its preview. */
function next(preview: boolean): void {
  void import("./DoomsdayWelcome").then((m) => (preview ? m.previewDoomsdayWelcome() : m.offerDoomsdayWelcome()));
}

/** After the release notes of the update that brought it: how to drag a channel onto a stream, once. */
export async function offerMultiDragTip(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useMultiDragTip.setState({ open: true, preview: false, alone: false });
}

/** Opens the tip to see how it looks; remembers nothing. */
export function previewMultiDragTip(): void {
  useMultiDragTip.setState({ open: true, preview: true, alone: false });
}

/** Plays the tip again on its own, from Settings; remembers nothing. */
export function playMultiDragTip(): void {
  useMultiDragTip.setState({ open: true, preview: true, alone: true });
}

function close(): void {
  const { preview, alone } = useMultiDragTip.getState();
  useMultiDragTip.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (!alone) next(preview);
}

/**
 * The demo's acts, in order, each held this long (ms): the pointer goes to a channel in the sidebar, picks it up, carries it out
 * onto the stream, the stream offers the multistream, the channel is let go and the stream splits in two; then it all starts over.
 */
const ACTS = [
  ["rest", 900],
  ["reach", 750],
  ["grab", 400],
  ["carry", 1100],
  ["over", 1100],
  ["split", 2400],
  ["reset", 700],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = { rest: 0, reach: 0, grab: 0, carry: 1, over: 1, split: 2, reset: 2 };

/** Two made-up streamers: the one being watched, and the one in the sidebar that joins it. */
const WATCHED = { name: "nova", from: "#53fc18", to: "#0e7a3a", initial: "N" };
const JOINING = { name: "orbit", from: "#9146ff", to: "#ff5ea8", initial: "O" };
const OTHERS = [
  { from: "#f5c518", to: "#e5532d", initial: "K" },
  { from: "#38bdf8", to: "#2563eb", initial: "L" },
];

/** Where the pointer is in each act, in % of the demo. */
const POINTER: Record<Act, { left: number; top: number }> = {
  rest: { left: 72, top: 78 },
  reach: { left: 8.5, top: 41 },
  grab: { left: 8.5, top: 41 },
  carry: { left: 46, top: 52 },
  over: { left: 58, top: 50 },
  split: { left: 80, top: 82 },
  reset: { left: 72, top: 78 },
};

function Face({ from, to, initial, size = "size-7" }: { from: string; to: string; initial: string; size?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full text-[0.625rem] font-bold text-white ring-2 ring-graphite", size)}
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initial}
    </span>
  );
}

/** A stream's picture: its colours drifting slowly, its name in the corner. */
function Stream({ streamer, className }: { streamer: typeof WATCHED; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-lg bg-black", className)}>
      <div
        className="absolute -inset-1/2 opacity-70 motion-safe:animate-spin"
        style={{
          animationDuration: "14s",
          background: `conic-gradient(from 0deg, ${streamer.from}, ${streamer.to}, #0b0b0c, ${streamer.from})`,
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
      <span
        className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold"
        style={{ color: streamer.from }}
      >
        {streamer.name}
      </span>
      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-alert px-1 py-px text-[0.5rem] font-bold text-white">
        {t("LIVE")}
      </span>
    </div>
  );
}

/** The app in miniature, playing the gesture through. */
function Demo({ act }: { act: Act }) {
  const carrying = act === "carry" || act === "over";
  const lifted = act === "grab" || carrying;
  const split = act === "split";
  const pointer = POINTER[act];
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      {/* The sidebar, with the channel that will be picked up second from the top. */}
      <div className="absolute inset-y-0 left-0 flex w-[17%] flex-col items-center gap-[7%] border-r border-white/[0.05] bg-graphite/60 pt-[9%]">
        <Face {...OTHERS[0]!} />
        <span
          className={cn(
            "relative transition-[scale,opacity] duration-300 ease-out-quick",
            act === "grab" && "scale-110",
            carrying && "opacity-30",
            act === "reach" && "scale-105",
          )}
        >
          <Face {...JOINING} />
          <span
            className={cn(
              "absolute -inset-1 rounded-full ring-2 ring-signal transition-opacity duration-200",
              act === "reach" || act === "grab" ? "opacity-100" : "opacity-0",
            )}
          />
        </span>
        <Face {...OTHERS[1]!} />
      </div>

      {/* The stream being watched; dropped on, it becomes two. */}
      <div className="absolute top-[8%] right-[4%] bottom-[8%] left-[21%]">
        <div
          className={cn(
            "grid size-full gap-1.5 transition-[grid-template-columns] duration-500 ease-out-quick",
            split ? "grid-cols-[1fr_1fr]" : "grid-cols-[1fr_0fr]",
          )}
        >
          <Stream streamer={WATCHED} className="ring-1 ring-white/[0.06]" />
          <Stream
            streamer={JOINING}
            className={cn(
              "ring-1 ring-white/[0.06] transition-[opacity,scale] duration-500 ease-out-quick",
              split ? "scale-100 opacity-100" : "scale-90 opacity-0",
            )}
          />
        </div>
        {/* What the real player shows while a channel is carried over it. */}
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center rounded-lg transition-[background-color,opacity] duration-300",
            carrying ? "opacity-100" : "opacity-0",
            act === "over" ? "bg-black/60" : "bg-black/15",
          )}
        >
          <span
            className={cn(
              "absolute inset-1 rounded-lg border-2 transition-[border-color,box-shadow] duration-300",
              act === "over" ? "border-solid border-signal shadow-[inset_0_0_40px_rgb(83_252_24/0.15)]" : "border-dashed border-signal/40",
            )}
          />
          <div
            className={cn(
              "flex items-center gap-2 transition-[opacity,scale] duration-300 ease-out-quick",
              act === "over" ? "scale-100 opacity-100" : "scale-90 opacity-0",
            )}
          >
            <Face {...WATCHED} size="size-8" />
            <span className="grid size-5 place-items-center rounded-full bg-signal text-signal-ink">
              <Plus className="size-3" strokeWidth={3} />
            </span>
            <Face {...JOINING} size="size-8" />
          </div>
        </div>
      </div>

      {/* The pointer, and the channel it carries. */}
      <div
        className={cn(
          "absolute transition-[left,top,opacity] ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" ? "opacity-0 duration-300" : "opacity-100",
          act === "carry" || act === "reach" ? "duration-[900ms]" : "duration-500",
        )}
        style={{ left: `${pointer.left}%`, top: `${pointer.top}%` }}
      >
        <span
          className={cn(
            "absolute top-2 left-3 flex items-center gap-1.5 rounded-full bg-graphite/95 py-0.5 pr-2.5 pl-0.5 whitespace-nowrap shadow-[var(--shadow-pop)] ring-2 ring-signal transition-[opacity,scale] duration-200 ease-out-quick",
            carrying ? "scale-100 opacity-100" : "scale-75 opacity-0",
          )}
        >
          <Face {...JOINING} size="size-5" />
          <span className="text-[0.625rem] font-semibold text-paper">{JOINING.name}</span>
        </span>
        <MousePointer2
          className={cn(
            "relative size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)] transition-transform duration-150",
            lifted && act !== "carry" && act !== "over" && "scale-90",
          )}
        />
      </div>
    </div>
  );
}

const STEPS = ["Grab a channel in the sidebar", "Drag it onto the stream you watch", "Let go: the two play side by side"];

/** "Two streams, one move": the gesture that makes a multistream, played in a small copy of the app, with the three steps under it. */
export function MultiDragTip() {
  const open = useMultiDragTip((s) => s.open);
  const act = useActs(ACTS, open, "split");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const step = STEP[act];
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-escape-layer
      aria-label={t("Two streams, one move")}
      onClick={close}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/75 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative flex max-h-[94vh] w-[640px] max-w-[94vw] flex-col gap-5 overflow-y-auto rounded-3xl bg-graphite p-6 shadow-[0_40px_140px_-20px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)] @[560px]:p-8"
      >
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-signal uppercase">{t("New in SideKick")}</p>
          <h2 className="mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-paper">
            {t("Two streams, one move")}
          </h2>
          <p className="mt-2 max-w-[58ch] text-[0.875rem] leading-relaxed text-mist">
            {t(
              "Drag a channel from the sidebar onto the stream you are watching, and the two play side by side in a multistream. The stream you watch goes on without loading again.",
            )}
          </p>
        </div>
        <Demo act={act} />
        <ol className="grid gap-2 @[560px]:grid-cols-3">
          {STEPS.map((line, i) => (
            <li
              key={line}
              className={cn(
                "flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[0.8125rem] leading-snug ring-1 transition-[background-color,color,box-shadow] duration-300",
                i === step ? "bg-signal-soft text-paper ring-signal/40" : "bg-raised/40 text-mist ring-white/[0.04]",
              )}
            >
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold transition-colors duration-300",
                  i === step ? "bg-signal text-signal-ink" : "bg-raised text-fog",
                )}
              >
                {i + 1}
              </span>
              {t(line)}
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-3 border-t border-seam pt-5 @[560px]:flex-row @[560px]:items-center @[560px]:justify-between">
          <p className="text-xs text-fog">{t("In the multistream, drag a stream by its name to move it to another place.")}</p>
          <Button variant="primary" onClick={close} className="shrink-0 self-end px-6">
            {t("Got it")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("multi-drag-tip", MultiDragTip);
