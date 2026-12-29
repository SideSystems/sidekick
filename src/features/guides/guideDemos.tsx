/**
 * The demos of the how-to guides (Settings, Tips): the app in miniature, each run by an act table (useActs) with CSS transitions
 * doing the motion. Everything is placed in percent of the demo, so the pointer lands on what it clicks at any size. Names are
 * made up.
 */
import type { ReactNode } from "react";
import { Gift, Images, LayoutDashboard, LoaderCircle, MessagesSquare, MousePointer2, Pin, Smile, User } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

export type Acts<A extends string> = readonly (readonly [A, number])[];

/** The demo's box: 16:8.5, like the update tips. */
export function DemoFrame({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      {children}
    </div>
  );
}

/** The pointer at `at` (% of the demo; its tip is the top left corner), with a ring on each click. */
export function GuidePointer({ at, click, hidden }: { at: { left: number; top: number }; click: string | null; hidden?: boolean }) {
  return (
    <div
      className={cn(
        "absolute z-30 transition-[left,top,opacity] duration-700 ease-[cubic-bezier(0.45,0,0.2,1)]",
        hidden ? "opacity-0" : "opacity-100",
      )}
      style={{ left: `${at.left}%`, top: `${at.top}%` }}
    >
      {click && (
        <span
          key={click}
          className="absolute -top-2 -left-2 size-4 animate-ping rounded-full ring-2 ring-signal [animation-fill-mode:forwards] [animation-iteration-count:1]"
        />
      )}
      <MousePointer2
        key={click ?? "idle"}
        className={cn(
          "relative size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)]",
          click && "animate-[pointer-press_280ms_ease-out]",
        )}
      />
    </div>
  );
}

/** A made-up stream filling a box. */
function Stream({ className, label }: { className: string; label?: string }) {
  return (
    <div className={cn("absolute overflow-hidden rounded-lg bg-black ring-1 ring-white/[0.06]", className)}>
      <div className="absolute inset-0 opacity-60" style={{ background: "linear-gradient(135deg,#1d3b2a,#0b0b0c 60%,#2b1d3b)" }} />
      {label && (
        <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-signal">
          {label}
        </span>
      )}
    </div>
  );
}

const LINES = [
  { name: "mira", color: "#53fc18", text: "gg 🔥" },
  { name: "tobi", color: "#38bdf8", text: "that was clean" },
  { name: "kaja", color: "#ff5ea8", text: "W stream" },
  { name: "lux", color: "#f5c518", text: "what game is next?" },
];

function ChatLine({
  name,
  color,
  text,
  className,
  delay,
}: {
  name: string;
  color: string;
  text: string;
  className?: string;
  delay?: number;
}) {
  return (
    <span
      className={cn("block truncate text-[0.5625rem] leading-snug text-paper", className)}
      style={{ transitionDelay: `${delay ?? 0}ms` }}
    >
      <span className="font-semibold" style={{ color }}>
        {name}
      </span>{" "}
      {text}
    </span>
  );
}

// ───────────────────────── SideChat ─────────────────────────

export const SIDECHAT_ACTS = [
  ["rest", 700],
  ["reach", 900],
  ["menu", 900],
  ["aim", 750],
  ["open", 700],
  ["chat", 2800],
  ["reset", 500],
] as const satisfies Acts<string>;
export type SideChatAct = (typeof SIDECHAT_ACTS)[number][0];
export const SIDECHAT_STEP: Record<SideChatAct, number> = { rest: 0, reach: 0, menu: 0, aim: 1, open: 1, chat: 2, reset: 2 };

/**
 * As in the app: the account menu is your picture at the foot of the sidebar, and it opens up and to the right. The picture's
 * middle is at (3.5%, 91%); SideChat's at (25%, 75%). The tip sits just above and left of each.
 */
const SIDECHAT_POINTER: Record<SideChatAct, { left: number; top: number }> = {
  rest: { left: 45, top: 55 },
  reach: { left: 3, top: 90 },
  menu: { left: 3, top: 90 },
  aim: { left: 24, top: 74 },
  open: { left: 24, top: 74 },
  chat: { left: 40, top: 80 },
  reset: { left: 45, top: 55 },
};

/** The account menu's SideChat: a small chat window that stays on top of the game. */
export function SideChatDemo({ act }: { act: SideChatAct }) {
  const menu = act === "menu" || act === "aim";
  const chatOpen = act === "open" || act === "chat";
  return (
    <DemoFrame>
      {/* The game being played fills the screen; SideKick's sidebar runs down the left. */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(160deg,#16324a,#0b0b0c 55%,#3b1d1d)" }} />
      <span className="absolute top-[45%] left-[28%] text-[0.625rem] font-semibold tracking-[0.2em] text-paper/25 uppercase">
        {t("Your game")}
      </span>
      <div className="absolute inset-y-0 left-0 w-[7%] bg-graphite/95" />
      {[10, 22, 34].map((top) => (
        <span key={top} className="absolute left-[1.75%] aspect-square w-[3.5%] rounded-full bg-paper/10" style={{ top: `${top}%` }} />
      ))}
      <span
        className={cn(
          "absolute top-[87.5%] left-[1.5%] grid aspect-square w-[4%] place-items-center rounded-full bg-gradient-to-br from-[#ff9a3d] to-[#ff3d77] text-white ring-2 transition-[box-shadow] duration-200",
          menu ? "ring-signal" : "ring-transparent",
        )}
      >
        <User className="size-2.5" />
      </span>
      {/* The account menu, opening up and to the right of the picture; its rows placed in percent (SideChat at 71–79%). */}
      <div
        className={cn(
          "absolute top-[38%] left-[9%] h-[57%] w-[32%] origin-bottom-left rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-150 ease-out-quick",
          menu ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0",
        )}
      >
        <span className="absolute top-[6%] left-[6%] flex items-center gap-1.5 text-[0.5625rem] font-semibold text-paper">
          <span className="size-3 rounded-full bg-gradient-to-br from-[#ff9a3d] to-[#ff3d77]" />
          vesna_live
        </span>
      </div>
      {[
        { top: 62, icon: <LayoutDashboard className="size-2.5" />, label: t("Creator dashboard") },
        { top: 71, icon: <MessagesSquare className="size-2.5" />, label: "SideChat", target: true },
        { top: 80, icon: <Gift className="size-2.5" />, label: t("Drops") },
      ].map((item) => (
        <span
          key={item.top}
          className={cn(
            "absolute left-[10%] flex h-[8%] w-[30%] items-center gap-1.5 rounded-lg px-2 text-[0.5625rem] transition-[opacity,background-color,color] duration-150",
            menu ? "opacity-100" : "opacity-0",
            item.target && act === "aim" ? "bg-hover text-paper" : "text-mist",
          )}
          style={{ top: `${item.top}%` }}
        >
          {item.icon}
          {item.label}
        </span>
      ))}
      {/* SideChat: its own small window over the game, pinned on top. */}
      <div
        className={cn(
          "absolute top-[16%] right-[5%] h-[68%] w-[32%] overflow-hidden rounded-xl border border-seam-strong bg-ink/95 shadow-[var(--shadow-pop)] transition-[opacity,scale,translate] duration-500 ease-out-quick",
          chatOpen ? "translate-y-0 scale-100 opacity-100" : "translate-y-3 scale-95 opacity-0",
        )}
      >
        <div className="flex h-[16%] items-center justify-between bg-graphite px-2">
          <span className="text-[0.5625rem] font-semibold text-paper">SideChat</span>
          <span className="flex items-center gap-1 rounded bg-signal-soft px-1 py-0.5 text-[0.5rem] font-semibold text-signal">
            <Pin className="size-2" /> {t("On top")}
          </span>
        </div>
        <div className="flex flex-col gap-1 p-2">
          {LINES.map((line, i) => (
            <ChatLine
              key={line.name}
              {...line}
              className={cn(
                "transition-[opacity,translate] duration-500",
                act === "chat" ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
              )}
              // The lines come in one by one while the window is open.
              delay={act === "chat" ? i * 450 : 0}
            />
          ))}
        </div>
      </div>
      <GuidePointer at={SIDECHAT_POINTER[act]} click={act === "menu" || act === "open" ? act : null} hidden={act === "reset"} />
    </DemoFrame>
  );
}

// ───────────────────────── Chat panel shared by Ctrl+V and SidePicker ─────────────────────────

/** The stream on the left, its chat on the right with the composer at the foot (61–96% wide, 80–92% tall). */
function ChatScene({ composer, posted, children }: { composer: ReactNode; posted: ReactNode; children?: ReactNode }) {
  return (
    <>
      <Stream className="top-[6%] bottom-[6%] left-[3%] w-[55%]" label="nova" />
      <div className="absolute top-[6%] right-[3%] bottom-[6%] left-[60%] rounded-lg bg-graphite/70 ring-1 ring-white/[0.06]" />
      <div className="absolute top-[10%] right-[5%] left-[62%] flex flex-col gap-1">
        {LINES.slice(0, 3).map((line) => (
          <ChatLine key={line.name} {...line} />
        ))}
        {posted}
      </div>
      <div className="absolute top-[80%] right-[4%] left-[61%] flex h-[12%] items-center gap-1 rounded-md bg-ink px-1.5 ring-1 ring-white/[0.08]">
        <span className="min-w-0 flex-1 truncate text-[0.5625rem] text-paper">{composer}</span>
      </div>
      {/* The composer's buttons, placed in percent: emotes at 85%, SidePicker at 90% (both 4% wide). */}
      <span className="absolute top-[82%] left-[84%] grid h-[8%] w-[4%] place-items-center text-fog">
        <Smile className="size-3" />
      </span>
      {children}
    </>
  );
}

function PostedPicture({ shown, from, to }: { shown: boolean; from: string; to: string }) {
  return (
    <span
      className={cn(
        "flex flex-col gap-0.5 transition-[opacity,translate] duration-500",
        shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
      )}
    >
      <ChatLine name="you" color="#53fc18" text="" />
      <span className="block aspect-video w-[55%] rounded" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} />
    </span>
  );
}

/**
 * The composer's image preview, as in the app (ComposerImagePreview): the picture, what it is, and under it Save to SidePicker
 * (or that it is saved already). Above the composer, 61–96% wide and 50–78% tall.
 */
function ComposerPreview({ shown, from, to, saved }: { shown: boolean; from: string; to: string; saved?: boolean }) {
  return (
    <div
      className={cn(
        "absolute top-[50%] right-[4%] left-[61%] flex h-[28%] items-start gap-1.5 rounded-lg bg-graphite p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-white/[0.06] transition-[opacity,translate,scale] duration-300 ease-out-quick",
        shown ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-1 scale-95 opacity-0",
      )}
    >
      <span className="block h-full w-[38%] shrink-0 rounded" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[0.5rem] font-semibold text-paper">{t("Image preview")}</span>
        <span className="text-[0.4375rem] leading-snug text-fog">{t("Chat will show this image with your message.")}</span>
        {saved ? (
          <span className="mt-0.5 text-[0.4375rem] font-semibold text-fog">{t("Already in your SidePicker.")}</span>
        ) : (
          <span className="mt-0.5 flex items-center gap-1 text-[0.4375rem] font-semibold text-paper">
            <span className="size-1.5 rounded-[2px] ring-1 ring-fog" />
            {t("Save to SidePicker")}
          </span>
        )}
      </span>
    </div>
  );
}

/** A key cap that goes down on `pressed`. */
function Key({ children, pressed }: { children: ReactNode; pressed: boolean }) {
  return (
    <span
      className={cn(
        "grid h-6 min-w-6 place-items-center rounded-md border border-b-[3px] border-seam-strong bg-raised px-1.5 text-[0.625rem] font-semibold text-paper transition-[translate,border-width,background-color] duration-150",
        pressed && "translate-y-[2px] border-b bg-signal-soft text-signal",
      )}
    >
      {children}
    </span>
  );
}

// ───────────────────────── Ctrl+V ─────────────────────────

export const PASTE_ACTS = [
  ["rest", 800],
  ["copied", 1000],
  ["keys", 800],
  ["upload", 1000],
  ["link", 1300],
  ["enter", 500],
  ["posted", 2400],
  ["reset", 500],
] as const satisfies Acts<string>;
export type PasteAct = (typeof PASTE_ACTS)[number][0];
export const PASTE_STEP: Record<PasteAct, number> = { rest: 0, copied: 0, keys: 1, upload: 1, link: 2, enter: 2, posted: 2, reset: 2 };

/** A copied picture pasted into the chat box with Ctrl+V: it goes to kappalol.com and its link waits in the box for Enter. */
export function PasteDemo({ act }: { act: PasteAct }) {
  const at = PASTE_ACTS.findIndex(([a]) => a === act);
  const copied = at >= 1 && at <= 2;
  const posted = act === "posted";
  const composer =
    act === "upload" ? (
      <span className="flex items-center gap-1 text-fog">
        <LoaderCircle className="size-2.5 motion-safe:animate-spin" /> {t("Uploading the picture…")}
      </span>
    ) : act === "link" || act === "enter" ? (
      <span className="motion-safe:animate-[fade-in_300ms_ease-out]">
        <span className="text-signal">https://kappalol.com/Xb3k</span>
      </span>
    ) : (
      <span className="text-fog">{t("Send a message")}</span>
    );
  return (
    <DemoFrame>
      <ChatScene composer={composer} posted={<PostedPicture shown={posted} from="#ff9a3d" to="#9146ff" />} />
      <ComposerPreview shown={act === "link" || act === "enter"} from="#ff9a3d" to="#9146ff" />
      {/* The copied screenshot, as the clipboard holds it. */}
      <div
        className={cn(
          "absolute top-[22%] left-[16%] w-[28%] rounded-lg bg-graphite p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-white/[0.08] transition-[opacity,scale,translate] duration-500 ease-out-quick",
          copied
            ? "translate-y-0 scale-100 opacity-100"
            : act === "upload"
              ? "translate-x-[90%] translate-y-[110%] scale-50 opacity-0"
              : "scale-95 opacity-0",
        )}
      >
        <span className="block aspect-video w-full rounded" style={{ background: "linear-gradient(135deg,#ff9a3d,#9146ff)" }} />
        <span className="mt-1 block text-center text-[0.5rem] text-fog">{t("Copied picture")}</span>
      </div>
      {/* The keys, over the composer. */}
      <div
        className={cn(
          "absolute top-[82%] right-[41%] flex items-center gap-1 transition-opacity duration-300",
          act === "keys" || act === "enter" ? "opacity-100" : "opacity-0",
        )}
      >
        {act === "enter" ? (
          <Key pressed>Enter</Key>
        ) : (
          <>
            <Key pressed={act === "keys"}>Ctrl</Key>
            <Key pressed={act === "keys"}>V</Key>
          </>
        )}
      </div>
    </DemoFrame>
  );
}

// ───────────────────────── SidePicker ─────────────────────────

export const PICKER_ACTS = [
  ["rest", 700],
  ["reach", 900],
  ["open", 900],
  ["aim", 800],
  ["pick", 1300],
  ["posted", 2300],
  ["reset", 500],
] as const satisfies Acts<string>;
export type PickerAct = (typeof PICKER_ACTS)[number][0];
export const PICKER_STEP: Record<PickerAct, number> = { rest: 0, reach: 0, open: 0, aim: 1, pick: 1, posted: 2, reset: 2 };

/** The SidePicker button's middle is at (91%, 86%); the picked picture's at (79%, 48.5%). */
const PICKER_POINTER: Record<PickerAct, { left: number; top: number }> = {
  rest: { left: 40, top: 60 },
  reach: { left: 90.5, top: 85 },
  open: { left: 90.5, top: 85 },
  aim: { left: 78.5, top: 48 },
  pick: { left: 78.5, top: 48 },
  posted: { left: 78.5, top: 48 },
  reset: { left: 40, top: 60 },
};

const SAVED = [
  { from: "#53fc18", to: "#0e7a3a" },
  { from: "#f5c518", to: "#e5532d" },
  { from: "#38bdf8", to: "#2563eb" },
  { from: "#ff5ea8", to: "#9146ff" },
  { from: "#a3a3a3", to: "#404040" },
  { from: "#ff9a3d", to: "#ff3d77" },
];

/** SidePicker: the composer's pictures button opens your saved pictures and GIFs; a click puts one's link in the box. */
export function SidePickerDemo({ act }: { act: PickerAct }) {
  const open = act === "open" || act === "aim";
  const picked = act === "pick" || act === "posted";
  const composer =
    picked && act !== "posted" ? (
      <span className="text-signal">https://kappalol.com/Gg7q</span>
    ) : (
      <span className="text-fog">{t("Send a message")}</span>
    );
  return (
    <DemoFrame>
      <ChatScene composer={composer} posted={<PostedPicture shown={act === "posted"} from={SAVED[1]!.from} to={SAVED[1]!.to} />}>
        <span
          className={cn(
            "absolute top-[82%] left-[89%] grid h-[8%] w-[4%] place-items-center rounded-sm transition-colors duration-150",
            open ? "bg-signal-soft text-signal" : "text-fog",
          )}
        >
          <Images className="size-3" />
        </span>
      </ChatScene>
      <ComposerPreview shown={act === "pick"} from={SAVED[1]!.from} to={SAVED[1]!.to} saved />
      {/* The picker above the composer: two rows of three, placed in percent (columns at 63, 74, 85%; rows at 42 and 58%). */}
      <div
        className={cn(
          "absolute top-[34%] right-[3%] left-[61%] h-[44%] origin-bottom-right rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-200 ease-out-quick",
          open ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0",
        )}
      >
        <span className="absolute top-[5%] left-[5%] text-[0.5rem] font-semibold text-mist">SidePicker</span>
      </div>
      {SAVED.map((picture, i) => (
        <span
          key={i}
          className={cn(
            "absolute h-[13%] w-[10%] rounded ring-2 transition-[opacity,box-shadow] duration-200",
            open ? "opacity-100" : "opacity-0",
            i === 1 && act === "aim" ? "ring-signal" : "ring-transparent",
          )}
          style={{
            left: `${63 + (i % 3) * 11}%`,
            top: `${42 + Math.floor(i / 3) * 16}%`,
            background: `linear-gradient(135deg, ${picture.from}, ${picture.to})`,
          }}
        />
      ))}
      <GuidePointer at={PICKER_POINTER[act]} click={act === "open" || act === "pick" ? act : null} hidden={act === "reset"} />
    </DemoFrame>
  );
}
