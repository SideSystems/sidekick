import { MousePointer2 } from "lucide-react";
import catchUpImage from "@/assets/latency/catch-up.gif";
import { canFollowStream } from "@/features/player/streamFlow";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { TipDialog } from "@/features/wizard/TipDialog";
import { createTip } from "@/features/wizard/tipStore";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

const STORAGE_KEY = "latency-tip";

/** Where the tip leads when it closes: the tip on the taskbar menu, which goes on to the others. */
function next(): void {
  void import("./JumpListTip").then((m) => m.offerJumpListTip());
}

const tip = createTip({
  key: STORAGE_KEY,
  next,
  // Linux keeps its own steering.
  available: canFollowStream,
});

/** After the release notes of the update that brought it: how the latency works now, once. Linux keeps its own steering. */
export const offerLatencyTip = tip.offer;
export const playLatencyTip = tip.play;

/**
 * The demo's acts, in order, each held this long (ms): playback is behind and catches up with live by itself, the pointer clicks
 * the latency, the window opens, and its slider is dragged toward smoother; then it all starts over.
 */
const ACTS = [
  ["behind", 900],
  ["chase1", 650],
  ["chase2", 650],
  ["chase3", 650],
  ["live", 1100],
  ["reach", 850],
  ["open", 2000],
  ["aim", 850],
  ["drag", 1100],
  ["hold", 1400],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = {
  behind: 0,
  chase1: 0,
  chase2: 0,
  chase3: 0,
  live: 0,
  reach: 1,
  open: 1,
  aim: 2,
  drag: 2,
  hold: 2,
  reset: 2,
};

/** What the latency shows in each act (s). */
const LATENCY: Record<Act, string> = {
  behind: "2.40",
  chase1: "1.90",
  chase2: "1.40",
  chase3: "0.90",
  live: "0.60",
  reach: "0.60",
  open: "0.60",
  aim: "0.60",
  drag: "1.10",
  hold: "1.60",
  reset: "1.60",
};

/** Where the pointer is in each act, in % of the demo. */
const REST = { left: 40, top: 78 };
const BADGE = { left: 87, top: 9 };
const KNOB = { left: 62, top: 73 };
const KNOB_SMOOTHER = { left: 77, top: 73 };
const POINTER: Record<Act, { left: number; top: number }> = {
  behind: REST,
  chase1: REST,
  chase2: REST,
  chase3: REST,
  live: REST,
  reach: BADGE,
  open: BADGE,
  aim: KNOB,
  drag: KNOB_SMOOTHER,
  hold: KNOB_SMOOTHER,
  reset: REST,
};

/** The arriving video in the demo's window, in % of its height: an even stream. */
const BARS = [50, 54, 48, 52, 50, 56, 49, 51, 53, 50, 47, 52, 50, 54, 50, 49];
const CHAT = [
  { color: "#53fc18", width: 62 },
  { color: "#ff5ea8", width: 78 },
  { color: "#38bdf8", width: 45 },
  { color: "#f5c518", width: 70 },
  { color: "#9146ff", width: 54 },
  { color: "#53fc18", width: 66 },
];

/** The app in miniature, playing it through. */
function Demo({ act }: { act: Act }) {
  const chasing = act.startsWith("chase");
  const opened = act === "open" || act === "aim" || act === "drag" || act === "hold";
  const smoother = act === "drag" || act === "hold";
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      {/* The stream, its colours drifting slowly. */}
      <div className="absolute top-[5%] bottom-[5%] left-[2.5%] w-[60%] overflow-hidden rounded-lg bg-black ring-1 ring-white/[0.06]">
        <div
          className="absolute -inset-1/2 opacity-70 motion-safe:animate-spin"
          style={{ animationDuration: "14s", background: "conic-gradient(from 0deg, #53fc18, #0e7a3a, #0b0b0c, #53fc18)" }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
        <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-signal">nova</span>
        <span className="absolute bottom-1.5 left-1.5 rounded bg-alert px-1 py-px text-[0.5rem] font-bold text-white">{t("LIVE")}</span>
      </div>

      {/* The chat, with the latency in its header. */}
      <div className="absolute inset-y-0 right-0 w-[35%] border-l border-white/[0.05] bg-graphite/60">
        <div className="flex h-[16%] items-center justify-end gap-1.5 border-b border-white/[0.05] px-[5%] text-[0.625rem] text-mist">
          {chasing && <img src={catchUpImage} alt="" className="h-5 w-auto" />}
          <span
            className={cn(
              "flex items-center gap-1 rounded px-1.5 py-0.5 ring-1 transition-[background-color,box-shadow] duration-200",
              act === "reach" || opened ? "bg-raised ring-signal/50" : "ring-transparent",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full transition-colors duration-300",
                act === "behind" || act === "chase1" || act === "chase2" ? "bg-amber" : "bg-ok",
              )}
            />
            {t("Latency")} <span className="font-mono tabular text-paper">{LATENCY[act]}s</span>
          </span>
        </div>
        <div className="flex flex-col gap-2 p-[6%]">
          {CHAT.map((line, i) => (
            <span key={i} className="flex items-center gap-1.5">
              <span className="h-1.5 w-[18%] rounded-full opacity-80" style={{ background: line.color }} />
              <span className="h-1.5 rounded-full bg-white/10" style={{ width: `${line.width}%` }} />
            </span>
          ))}
        </div>
      </div>

      {/* The window a click on the latency opens. */}
      <div
        className={cn(
          "absolute top-[18%] right-[2%] flex h-[74%] w-[46%] origin-top-right flex-col rounded-xl border border-seam-strong bg-graphite p-[2.5%] shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-300 ease-out-quick",
          opened ? "scale-100 opacity-100" : "scale-90 opacity-0",
        )}
      >
        <span className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-paper">
          <span className="size-1.5 rounded-full bg-ok" /> {t("The stream runs smoothly")}
        </span>
        <span className="mt-[4%] truncate text-[0.5625rem] text-mist">{t("Video coming from the streamer")}</span>
        <div className="mt-[2%] flex h-[34%] items-end gap-[1.5%] border-b border-seam-strong">
          {BARS.map((height, i) => (
            <span
              key={i}
              className="flex-1 bg-ok-dim transition-[height] duration-500 ease-out-quick"
              style={{ height: opened ? `${height * 1.5}%` : 0, transitionDelay: opened ? `${i * 25}ms` : "0ms" }}
            />
          ))}
        </div>
        {/* The slider sits where KNOB points. */}
        <div className="absolute inset-x-[7%] top-[75%] h-1 rounded-full bg-white/15">
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-signal transition-[width] duration-700 ease-[cubic-bezier(0.45,0,0.2,1)]"
            style={{ width: smoother ? "57%" : "18%" }}
          />
          <span
            className="absolute top-1/2 size-3 -translate-1/2 rounded-full bg-signal transition-[left] duration-700 ease-[cubic-bezier(0.45,0,0.2,1)]"
            style={{ left: smoother ? "57%" : "18%" }}
          />
        </div>
        <span className="absolute inset-x-[7%] bottom-[7%] flex justify-between text-[0.5625rem] text-fog">
          <span className={cn("transition-colors", !smoother && "text-paper")}>{t("Closer to live")}</span>
          <span className={cn("transition-colors", smoother && "text-paper")}>{t("Smoother")}</span>
        </span>
      </div>

      <MousePointer2
        className={cn(
          "absolute size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)] transition-[left,top,opacity,scale] duration-700 ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" && "opacity-0",
          (act === "open" || act === "drag") && "scale-90",
        )}
        style={{ left: `${POINTER[act].left}%`, top: `${POINTER[act].top}%` }}
      />
    </div>
  );
}

const STEPS = [
  "SideKick catches up with live by itself",
  "Click the latency to see how the stream is doing",
  "Drag the slider: closer to live, or smoother",
];

/** "Closer to live, fewer freezes": what the latency does now and what a click on it opens, in a small copy of the app. */
export function LatencyTip() {
  const open = tip.useOpen();
  const act = useActs(ACTS, open, "hold");
  if (!open) return null;
  return (
    <TipDialog
      eyebrow="New in SideKick"
      title="Closer to live, fewer freezes"
      text="SideKick automatically analyzes the stream's data flow and picks a safe latency from it, so the stream plays smoothly."
      steps={STEPS}
      step={STEP[act]}
      note="Green dot: all good. Orange: the stream arrives with dropouts, or you are further behind live."
      onClose={tip.close}
    >
      <Demo act={act} />
    </TipDialog>
  );
}

mountLazyOverlay(STORAGE_KEY, LatencyTip);
