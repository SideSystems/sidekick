/** Pictures for the first-run tour's streamer steps: who you are, and where SideChat lives. Act tables, see useActs. */
import { MessagesSquare, MonitorPlay, MousePointer2, Radio } from "lucide-react";
import { cn } from "@/lib/cn";
import { useActs } from "@/features/wizard/useActs";
import { t } from "@/i18n";
import type { Role } from "./role";

const EASE = "transition-all duration-500 ease-out-quick";

const ROLE_ACTS = [
  ["viewer", 1500],
  ["streamer", 1500],
] as const;

/** Two cards; until a choice is made they light in turn, then the chosen one stays lit and grows. */
export function RoleStage({ role }: { role: Role | null }) {
  const idle = useActs(ROLE_ACTS, role === null, "streamer");
  const lit = role ?? idle;
  const cards = [
    { id: "viewer" as const, icon: MonitorPlay, title: t("Viewer"), lines: [70, 45] },
    { id: "streamer" as const, icon: Radio, title: t("Streamer"), lines: [55, 65] },
  ];
  return (
    <div aria-hidden className="grid w-full grid-cols-2 gap-4">
      {cards.map(({ id, icon: Icon, title, lines }) => (
        <div
          key={id}
          className={cn(
            "flex aspect-[3/4] flex-col items-center justify-center gap-4 rounded-2xl border bg-raised/60 p-4",
            EASE,
            lit === id ? "scale-105 border-signal-line shadow-[var(--shadow-glow)]" : "scale-95 border-seam opacity-60",
          )}
        >
          <span
            className={cn(
              "grid size-16 place-items-center rounded-2xl",
              EASE,
              lit === id ? "bg-signal text-ink" : "bg-signal-soft text-signal",
            )}
          >
            <Icon className="size-8" />
          </span>
          <span className="text-sm font-semibold text-paper">{title}</span>
          <span className="flex w-full flex-col items-center gap-1.5">
            {lines.map((w, i) => (
              <span key={i} className="h-1.5 rounded bg-paper/15" style={{ width: `${w}%` }} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

const SIDECHAT_ACTS = [
  ["rest", 800],
  ["reach", 900],
  ["menu", 800],
  ["pick", 700],
  ["open", 2800],
  ["reset", 500],
] as const;

const LINES = [
  { name: "mira", color: "#ff5ea8", w: 62 },
  { name: "tobi", color: "#2bd2ff", w: 48 },
  { name: "kaja", color: "#f5c518", w: 70 },
  { name: "rex", color: "#53fc18", w: 40 },
];

/** The main window: the pointer opens the account menu, picks SideChat, and the chat comes out in a window of its own. */
export function SideChatStage() {
  const act = useActs(SIDECHAT_ACTS, true, "open");
  const menu = act === "menu" || act === "pick";
  const open = act === "open";
  const pointer = {
    rest: { left: 55, top: 45 },
    // Everything is placed in percent of the box (avatar at 2.7–7.3%, 84–91%; the menu at 62–92%, three rows), so the tip lands on it at any size.
    reach: { left: 5, top: 87 },
    menu: { left: 24, top: 67 },
    pick: { left: 24, top: 76 },
    open: { left: 70, top: 70 },
    reset: { left: 55, top: 45 },
  }[act];
  return (
    <div aria-hidden className="relative aspect-[16/10] w-full">
      <div className="absolute inset-0 overflow-hidden rounded-2xl border border-seam bg-ink shadow-[var(--shadow-pop)]">
        <div className="absolute inset-y-0 left-0 flex w-[10%] flex-col items-center gap-2 border-r border-seam py-3">
          {["#53fc18", "#9146ff", "#f5c518"].map((c) => (
            <span key={c} className="size-4 rounded-full opacity-70" style={{ background: c }} />
          ))}
          <span
            className={cn(
              "absolute top-[84%] left-[27%] aspect-square w-[46%] rounded-full ring-2",
              EASE,
              act === "reach" ? "ring-signal" : "ring-transparent",
            )}
            style={{ background: "linear-gradient(135deg,#53fc18,#0e7a3a)" }}
          />
        </div>
        <div
          className="absolute top-[8%] right-[5%] bottom-[8%] left-[14%] rounded-lg"
          style={{ background: "linear-gradient(135deg,#1f2a22,#0d1410)" }}
        />
        <div
          className={cn(
            "absolute top-[62%] left-[11%] flex h-[30%] w-[36%] flex-col rounded-lg border border-seam bg-graphite p-[1%] shadow-xl",
            EASE,
            menu ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
          )}
        >
          {[t("Creator dashboard"), t("SideChat"), t("Drops")].map((label) => (
            <span
              key={label}
              className={cn(
                "flex flex-1 items-center gap-1.5 rounded px-2 text-[0.6rem] text-mist transition-colors duration-200",
                label === t("SideChat") && act === "pick" && "bg-signal-soft text-signal",
              )}
            >
              {label === t("SideChat") && <MessagesSquare className="size-3" />}
              {label}
            </span>
          ))}
        </div>
      </div>
      {/* SideChat: its own small window, on top. */}
      <div
        className={cn(
          "absolute top-[6%] -right-[6%] h-[92%] w-[36%] overflow-hidden rounded-xl border border-signal-line bg-graphite shadow-[var(--shadow-pop)]",
          EASE,
          open ? "translate-x-0 opacity-100" : "translate-x-6 opacity-0",
        )}
      >
        <div className="flex items-center gap-1.5 border-b border-seam px-2 py-1.5 text-[0.6rem] font-semibold text-paper">
          <MessagesSquare className="size-3 text-signal" /> SideChat
        </div>
        <div className="flex flex-col gap-1.5 p-2">
          {LINES.map((l, i) => (
            <span
              key={l.name}
              className={cn("flex items-center gap-1", EASE, open ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0")}
              style={{ transitionDelay: open ? `${300 + i * 260}ms` : "0ms" }}
            >
              <span className="text-[0.55rem] font-semibold" style={{ color: l.color }}>
                {l.name}
              </span>
              <span className="h-1.5 rounded bg-paper/20" style={{ width: `${l.w}%` }} />
            </span>
          ))}
        </div>
      </div>
      <MousePointer2
        className={cn(
          "absolute z-20 size-5 fill-paper text-ink drop-shadow-[0_2px_4px_rgb(0_0_0/0.5)] transition-[left,top,scale] duration-700 ease-out-quick",
          (act === "menu" || act === "pick") && "scale-90",
        )}
        style={{ left: `${pointer.left}%`, top: `${pointer.top}%` }}
      />
    </div>
  );
}
