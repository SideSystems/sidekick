import { CalendarDays, Gift, Link, MousePointer2, Share2, Timer } from "lucide-react";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { TipDialog } from "@/features/wizard/TipDialog";
import { createTip } from "@/features/wizard/tipStore";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

const tip = createTip({ key: "dashboard-tip", next: () => undefined });

/** On the first visit to the dashboard: how blocks get on the channel, once. */
export const offerDashboardTip = tip.offer;
export const previewDashboardTip = tip.preview;
export const playDashboardTip = tip.play;

/**
 * The demo's acts, in order, each held this long (ms): the pointer takes the schedule from the list, carries it onto the grid and
 * lets it go, then moves it to the other side, where the links make room, and publishes; then it all starts over.
 */
const ACTS = [
  ["rest", 800],
  ["reach", 800],
  ["carry", 1100],
  ["added", 1000],
  ["hold", 700],
  ["move", 1200],
  ["moved", 900],
  ["aim", 900],
  ["published", 2400],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = {
  rest: 0,
  reach: 0,
  carry: 0,
  added: 0,
  hold: 1,
  move: 1,
  moved: 1,
  aim: 2,
  published: 2,
  reset: 2,
};

/** Where the pointer is in each act, in % of the demo. */
const POINTER: Record<Act, { left: number; top: number }> = {
  rest: { left: 60, top: 84 },
  reach: { left: 12, top: 29 },
  carry: { left: 42, top: 46 },
  added: { left: 42, top: 46 },
  hold: { left: 42, top: 46 },
  move: { left: 78, top: 46 },
  moved: { left: 78, top: 46 },
  aim: { left: 91, top: 9 },
  published: { left: 91, top: 9 },
  reset: { left: 60, top: 84 },
};

const PALETTE = [CalendarDays, Timer, Share2, Link, Gift];
const LEFT = "26%";
const RIGHT = "62.5%";
const HALF = "34%";

function Schedule() {
  return (
    <div className="flex size-full flex-col justify-center gap-[7%] rounded-xl bg-raised px-[8%]">
      {["w-4/5", "w-3/5", "w-2/3"].map((width, i) => (
        <span key={width} className="flex items-center gap-2">
          <span className={cn("size-3.5 shrink-0 rounded", i === 0 ? "bg-signal" : "bg-hover")} />
          <span className={cn("h-1.5 rounded-full", width, i === 0 ? "bg-signal-line" : "bg-hover")} />
        </span>
      ))}
    </div>
  );
}

/** The dashboard in miniature, playing it through. */
function Demo({ act }: { act: Act }) {
  const pointer = POINTER[act];
  const carried = act === "carry" || act === "move";
  const onGrid = !["rest", "reach", "carry", "reset"].includes(act);
  const atRight = ["move", "moved", "aim", "published", "reset"].includes(act);
  const pressed = act === "hold" || act === "published" || carried;
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink">
      {/* The list of blocks; the schedule is taken from it. */}
      <div className="absolute inset-y-[5%] left-[2%] flex w-[20%] flex-col gap-[3%] rounded-xl bg-graphite px-[1.5%] pt-[6%]">
        {PALETTE.map((Icon, i) => (
          <span
            key={i}
            className={cn(
              "flex h-[14%] items-center gap-2 rounded-lg px-2 text-mist transition-[background-color,opacity] duration-200",
              i === 0 && act === "reach" && "bg-hover text-paper",
              i === 0 && (onGrid || act === "carry") && "opacity-35",
            )}
          >
            <Icon className="size-3.5 shrink-0" />
            <span className={cn("h-1.5 rounded-full bg-hover", i % 2 ? "w-1/2" : "w-2/3")} />
          </span>
        ))}
      </div>

      <span
        className={cn(
          "absolute top-[5%] right-[3.5%] rounded-full px-3 py-1 text-[0.625rem] font-semibold transition-[background-color,color,scale] duration-200",
          onGrid && act !== "published" ? "bg-signal text-signal-ink" : "bg-raised text-fog",
          act === "published" && "scale-95",
        )}
      >
        {act === "published" ? t("Published") : t("Publish")}
      </span>

      {/* The free cells of the grid. */}
      <div className="absolute top-[21%] right-[3.5%] bottom-[7%] left-[26%] grid grid-cols-6 grid-rows-4 gap-1.5">
        {Array.from({ length: 24 }, (_, i) => (
          <span key={i} className="rounded-md bg-paper/[0.03]" />
        ))}
      </div>

      {/* The links that are there already; the schedule pushes them down. */}
      <div
        className="absolute flex h-[20%] items-center justify-center gap-2 rounded-xl bg-raised transition-[top] duration-500 ease-out-quick"
        style={{ left: RIGHT, width: HALF, top: atRight ? "64%" : "21%" }}
      >
        {["bg-[#e62117]", "bg-[#c13584]", "bg-[#5865f2]"].map((colour) => (
          <span key={colour} className={cn("size-5 rounded-md", colour)} />
        ))}
      </div>

      <div
        className={cn(
          "absolute top-[21%] h-[41%] transition-[left,opacity,scale] ease-out-quick",
          act === "move" ? "duration-[900ms]" : "duration-300",
          onGrid ? "scale-100 opacity-100" : "scale-90 opacity-0",
        )}
        style={{ left: atRight ? RIGHT : LEFT, width: HALF }}
      >
        <Schedule />
        <span
          className={cn(
            "absolute inset-0 rounded-xl ring-2 ring-signal transition-opacity duration-200",
            act === "aim" || act === "published" ? "opacity-0" : "opacity-100",
          )}
        />
      </div>

      {/* The pointer, and the block it carries from the list. */}
      <div
        className={cn(
          "absolute transition-[left,top,opacity] ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" ? "opacity-0 duration-300" : "opacity-100",
          carried || act === "reach" || act === "aim" ? "duration-[800ms]" : "duration-500",
        )}
        style={{ left: `${pointer.left}%`, top: `${pointer.top}%` }}
      >
        <div
          className={cn(
            "absolute -top-6 -left-14 h-20 w-36 shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-200 ease-out-quick",
            act === "carry" ? "scale-100 opacity-95" : "scale-75 opacity-0",
          )}
        >
          <Schedule />
        </div>
        <MousePointer2
          className={cn(
            "relative size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)] transition-transform duration-150",
            pressed && "scale-90",
          )}
        />
      </div>
    </div>
  );
}

const STEPS = ["Drag a block onto the grid", "Move it where you want it", "Publish it for your viewers"];

/** "Your channel your way": a block is added, moved and published in a small copy of the dashboard, with the three steps under it. */
export function DashboardTip() {
  const open = tip.useOpen();
  const act = useActs(ACTS, open, "published");
  if (!open) return null;
  return (
    <TipDialog
      eyebrow="Streamer Dashboard"
      title="Your channel your way"
      text="Put blocks under your stream: a schedule, links, a countdown, a discount code. Viewers in SideKick see them once you publish."
      steps={STEPS}
      step={STEP[act]}
      note="Until you publish, your changes stay on this computer."
      onClose={tip.close}
    >
      <Demo act={act} />
    </TipDialog>
  );
}

mountLazyOverlay("dashboard-tip", DashboardTip);
