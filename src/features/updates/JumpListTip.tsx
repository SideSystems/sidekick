import { MessageSquare, MousePointer2, Volume2, X } from "lucide-react";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { DemoFace } from "@/features/wizard/DemoFace";
import { TipDialog } from "@/features/wizard/TipDialog";
import { createTip } from "@/features/wizard/tipStore";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { platform } from "@/lib/platform";
import { t } from "@/i18n";

const STORAGE_KEY = "jump-list-tip";

/** Where the tip leads when it closes: the SideKick Partners announcement (which goes on to the others), or its preview. */
function next(preview: boolean): void {
  void import("./PartnerWelcome").then((m) => (preview ? m.previewPartnerWelcome() : m.offerPartnerWelcome()));
}

const tip = createTip({
  key: STORAGE_KEY,
  next,
  // Only Windows has that menu.
  available: () => platform === "windows",
});

/** After the release notes of the update that brought the taskbar menu: how it works, once. Only Windows has that menu. */
export const offerJumpListTip = tip.offer;
export const previewJumpListTip = tip.preview;
export const playJumpListTip = tip.play;

/**
 * The demo's acts, in order, each held this long (ms): the pointer goes down to SideKick on the taskbar and right-clicks it, the
 * menu rises with the favorites, the channels watched last and SideChat; it picks a favorite, the menu goes and the channel opens
 * in a new panel in front; and it all starts over.
 */
const ACTS = [
  ["rest", 900],
  ["reach", 900],
  ["menu", 1400],
  ["aim", 1000],
  ["open", 1800],
  ["hold", 1200],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = { rest: 0, reach: 0, menu: 0, aim: 1, open: 2, hold: 2, reset: 2 };

/** Made-up streamers: nova is on; orbit and kestrel are favorites, lumen and tundra were watched last. Orbit gets picked. */
const NOVA = { name: "nova", from: "#53fc18", to: "#0e7a3a", initial: "N" };
const ORBIT = { name: "orbit", from: "#9146ff", to: "#ff5ea8", initial: "O" };
const KESTREL = { name: "kestrel", from: "#f5c518", to: "#e5532d", initial: "K" };
const LUMEN = { name: "lumen", from: "#38bdf8", to: "#2563eb", initial: "L" };
const TUNDRA = { name: "tundra", from: "#f472b6", to: "#7c3aed", initial: "T" };

/** Where the pointer is in each act, in % of the demo: the taskbar button, then orbit in the menu. */
const POINTER: Record<Act, { left: number; top: number }> = {
  rest: { left: 30, top: 55 },
  reach: { left: 55, top: 93 },
  menu: { left: 55, top: 93 },
  aim: { left: 54, top: 18 },
  open: { left: 54, top: 18 },
  hold: { left: 54, top: 18 },
  reset: { left: 30, top: 55 },
};

/** A mouse seen from above with the pressed button lit. */
function ClickMouse({ pressed }: { pressed: "left" | "right" | null }) {
  return (
    <span
      className={cn(
        "absolute -top-1 -left-6 flex h-6 w-4 justify-center overflow-hidden rounded-full border-[1.5px] border-paper bg-black/70 pt-1 transition-[opacity,scale] duration-200 ease-out-quick",
        pressed ? "scale-100 opacity-100" : "scale-75 opacity-0",
      )}
    >
      <span className={cn("absolute top-0 left-0 h-[45%] w-1/2 transition-colors", pressed === "left" && "bg-signal")} />
      <span className={cn("absolute top-0 right-0 h-[45%] w-1/2 transition-colors", pressed === "right" && "bg-signal")} />
      <span className="relative h-1.5 w-[3px] rounded-full bg-paper" />
    </span>
  );
}

/** SideKick's taskbar button: the black tile with the green lettering. */
function SideKickTile({ size }: { size: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-[22%] bg-black leading-[0.85] ring-1 ring-white/10", size)}>
      <span className="text-center text-[0.3125rem] font-black tracking-tight text-signal">
        SIDE
        <br />
        KICK
      </span>
    </span>
  );
}

/** A channel row of the menu: its avatar and name, as Windows lists them. */
function Row({ channel, lit }: { channel: typeof NOVA; lit?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-[10%] items-center gap-1.5 rounded-md px-1.5 text-[0.5625rem] text-paper transition-colors duration-200",
        lit && "bg-white/[0.08]",
      )}
    >
      <DemoFace {...channel} size="size-3" />
      {channel.name}
    </span>
  );
}

function Heading({ children }: { children: string }) {
  return <span className="flex h-[7%] items-end px-1.5 pb-0.5 text-[0.4375rem] font-semibold text-fog">{children}</span>;
}

/** The desktop in miniature: SideKick open on nova, the taskbar under it, and the menu its button opens. */
function Demo({ act }: { act: Act }) {
  const opened = act === "open" || act === "hold";
  const menuOpen = act === "menu" || act === "aim";
  const clicking = act === "menu" || act === "open";
  const pointer = POINTER[act];
  const shown = opened ? ORBIT : NOVA;
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-[#0d1117] ring-1 ring-white/[0.06]">
      {/* The wallpaper, faint behind the window. */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,rgb(83_252_24/0.10),transparent_60%),radial-gradient(ellipse_at_80%_70%,rgb(145_70_255/0.10),transparent_55%)]" />

      {/* SideKick's window: the panels' strip on top, the stream under it. */}
      <div className="absolute top-[5%] right-[6%] bottom-[16%] left-[6%] overflow-hidden rounded-lg bg-ink ring-1 ring-white/[0.08]">
        <div className="absolute inset-x-0 top-0 flex h-[13%] items-center gap-[1.5%] border-b border-white/[0.05] px-[2%]">
          {(opened ? [NOVA, ORBIT] : [NOVA]).map((p) => (
            <span
              key={p.name}
              className={cn(
                "flex h-[70%] w-[18%] items-center gap-1 rounded-md px-1.5 text-[0.5625rem] font-medium transition-colors duration-200",
                p === shown ? "bg-white/[0.075] text-paper ring-1 ring-white/[0.09]" : "text-fog",
                p === ORBIT && "motion-safe:animate-[tab-in_260ms_var(--ease-out-quick),tab-land_700ms_260ms_ease-out]",
              )}
            >
              <DemoFace {...p} size="size-3" />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              {p === shown && <Volume2 className="size-2.5 shrink-0 text-signal" />}
            </span>
          ))}
        </div>
        <div className="absolute top-[17%] right-[3%] bottom-[5%] left-[3%] overflow-hidden rounded-md bg-black">
          <div
            className="absolute -inset-1/2 opacity-60 transition-[background] duration-500 motion-safe:animate-spin"
            style={{
              animationDuration: "14s",
              background: `conic-gradient(from 0deg, ${shown.from}, ${shown.to}, #0b0b0c, ${shown.from})`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
          <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-signal">
            {shown.name}
          </span>
        </div>
      </div>

      {/* The taskbar: other apps as plain tiles, SideKick lit while its menu is open. */}
      <div className="absolute inset-x-0 bottom-0 flex h-[11%] items-center justify-center gap-[1.6%] border-t border-white/[0.06] bg-black/70 backdrop-blur">
        {["#3b82f6", "#e5532d", "#a855f7"].map((color) => (
          <span key={color} className="aspect-square h-[62%] rounded-[22%] opacity-70" style={{ background: color }} />
        ))}
        <span
          className={cn(
            "relative grid aspect-square h-[78%] place-items-center rounded-md transition-colors duration-200",
            menuOpen && "bg-white/[0.1]",
          )}
        >
          <SideKickTile size="h-[82%] aspect-square" />
          <span className="absolute -bottom-px h-[2px] w-[30%] rounded-full bg-fog" />
        </span>
        <span className="aspect-square h-[62%] rounded-[22%] bg-[#64748b] opacity-70" />
      </div>

      {/* The menu, as Windows draws it: the favorites, the channels watched last, SideChat, then SideKick and Close window. */}
      <div
        className={cn(
          "absolute top-[8%] bottom-[13%] left-[47%] flex w-[25%] origin-bottom flex-col rounded-lg border border-white/[0.08] bg-[#202020]/95 p-[0.6%] shadow-[var(--shadow-pop)] transition-[opacity,translate] duration-200 ease-out-quick",
          menuOpen ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-[6%] opacity-0",
        )}
      >
        <Heading>{t("Favorites")}</Heading>
        <Row channel={ORBIT} lit={act === "aim"} />
        <Row channel={KESTREL} />
        <Heading>{t("Recently watched")}</Heading>
        <Row channel={LUMEN} />
        <Row channel={TUNDRA} />
        <span className="my-[1.5%] h-px bg-white/[0.07]" />
        <span className="flex h-[10%] items-center gap-1.5 px-1.5 text-[0.5625rem] text-paper">
          <MessageSquare className="size-3 text-signal" />
          {t("Open SideChat")}
        </span>
        <span className="my-[1.5%] h-px bg-white/[0.07]" />
        <span className="flex h-[10%] items-center gap-1.5 px-1.5 text-[0.5625rem] text-paper">
          <SideKickTile size="size-3" />
          SideKick
        </span>
        <span className="flex h-[10%] items-center gap-1.5 px-1.5 text-[0.5625rem] text-mist">
          <X className="size-3" />
          {t("Close window")}
        </span>
      </div>

      {/* The pointer, with the mouse's pressed button shown on each click. */}
      <div
        className={cn(
          "absolute transition-[left,top,opacity] ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" ? "opacity-0 duration-300" : "opacity-100",
          act === "reach" || act === "aim" ? "duration-[800ms]" : "duration-500",
        )}
        style={{ left: `${pointer.left}%`, top: `${pointer.top}%` }}
      >
        {clicking && (
          <span
            key={act}
            className="absolute -top-2 -left-2 size-4 animate-ping rounded-full ring-2 ring-signal [animation-fill-mode:forwards] [animation-iteration-count:1]"
          />
        )}
        <MousePointer2
          key={clicking ? act : "idle"}
          className={cn(
            "relative size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)]",
            clicking && "animate-[pointer-press_280ms_ease-out]",
          )}
        />
        <ClickMouse pressed={act === "menu" ? "right" : act === "open" ? "left" : null} />
      </div>
    </div>
  );
}

const STEPS = [
  "Right-click SideKick on the taskbar",
  "Pick a favorite, one of the last five channels you watched, or SideChat",
  "It opens in a new panel, in front",
];

/** The taskbar menu: SideKick's button right-clicked, a favorite picked, played in a small copy of the desktop, with the steps under it. */
export function JumpListTip() {
  const open = tip.useOpen();
  const act = useActs(ACTS, open, "hold");
  if (!open) return null;
  return (
    <TipDialog
      eyebrow="New in SideKick"
      title="Your channels on the taskbar"
      text="Right-click SideKick on the Windows taskbar: your favorites and the channels you watched last are right there, with their avatars. Pick one and it opens in a new panel, even while you watch something else."
      steps={STEPS}
      step={STEP[act]}
      onClose={tip.close}
    >
      <Demo act={act} />
    </TipDialog>
  );
}

mountLazyOverlay("jump-list-tip", JumpListTip);
