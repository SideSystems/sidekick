import { EyeOff, MousePointer2, Settings as SettingsIcon, Star } from "lucide-react";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { TipDialog } from "@/features/wizard/TipDialog";
import { createTip } from "@/features/wizard/tipStore";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

const STORAGE_KEY = "hide-channel-tip";

/** Where the tip leads when it closes: the Twitch announcement (which goes on to the other tips and offers), or its preview. */
function next(preview: boolean): void {
  void import("./TwitchWelcome").then((m) => (preview ? m.previewTwitchWelcome() : m.offerTwitchWelcome()));
}

const tip = createTip({
  key: STORAGE_KEY,
  next,
});

/** After the release notes of the update that brought it: how to hide a channel from the sidebar, once. */
export const offerHideChannelTip = tip.offer;
export const previewHideChannelTip = tip.preview;
export const playHideChannelTip = tip.play;

/**
 * The demo's acts, in order, each held this long (ms): the pointer goes to a channel in the sidebar and right-clicks it, the menu
 * opens, the pointer picks Hide, the channel leaves the sidebar; then the pointer clicks Settings at the bottom of the sidebar, the
 * card lists the channel under Hidden channels, Show brings it back, and it all starts over.
 */
const ACTS = [
  ["rest", 800],
  ["reach", 850],
  ["menu", 800],
  ["aim", 700],
  ["hide", 1400],
  ["gear", 900],
  ["settings", 900],
  ["aimShow", 900],
  ["show", 800],
  ["back", 1500],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = {
  rest: 0,
  reach: 0,
  menu: 0,
  aim: 1,
  hide: 1,
  gear: 2,
  settings: 2,
  aimShow: 2,
  show: 2,
  back: 2,
  reset: 2,
};

/** Made-up streamers in the sidebar; the second one gets hidden. */
const CHANNELS = [
  { name: "nova", game: "Just Chatting", from: "#53fc18", to: "#0e7a3a", initial: "N" },
  { name: "orbit", game: "Slots", from: "#9146ff", to: "#ff5ea8", initial: "O" },
  { name: "kestrel", game: "Valorant", from: "#f5c518", to: "#e5532d", initial: "K" },
  { name: "lumen", game: "Minecraft", from: "#38bdf8", to: "#2563eb", initial: "L" },
];
const HIDDEN = 1;
const HIDDEN_CHANNEL = CHANNELS[HIDDEN]!;
/** Top of each sidebar row, in % of the demo, and how far the rows under the hidden one move up. */
const ROW_TOP = 12;
const ROW_STEP = 17;

/** Where the pointer is in each act, in % of the demo. */
const POINTER: Record<Act, { left: number; top: number }> = {
  rest: { left: 70, top: 80 },
  reach: { left: 15, top: 34 },
  menu: { left: 15, top: 34 },
  aim: { left: 24, top: 52 },
  hide: { left: 24, top: 52 },
  // Settings at the bottom of the sidebar, then the card's Show button, which it presses and stays on while the card closes.
  gear: { left: 7, top: 90 },
  settings: { left: 7, top: 90 },
  aimShow: { left: 84, top: 39 },
  show: { left: 84, top: 39 },
  back: { left: 84, top: 39 },
  reset: { left: 70, top: 80 },
};

function Face({ from, to, initial, size = "size-6" }: { from: string; to: string; initial: string; size?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full text-[0.5625rem] font-bold text-white ring-2 ring-graphite", size)}
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initial}
    </span>
  );
}

/** The app in miniature, playing the gesture through. */
function Demo({ act }: { act: Act }) {
  const hidden = act === "hide" || act === "gear" || act === "settings" || act === "aimShow" || act === "show";
  const hovered = act === "reach" || act === "menu" || act === "aim";
  const menuOpen = act === "menu" || act === "aim";
  const settingsOpen = act === "settings" || act === "aimShow" || act === "show";
  // The acts that start with a click where the pointer already is: the right-click, Hide, Settings, Show (while the card is still open).
  const clicking = act === "menu" || act === "hide" || act === "settings" || act === "show";
  const pointer = POINTER[act];
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      {/* The sidebar, expanded: picture, name and game per row, the hidden one second from the top. */}
      <div className="absolute inset-y-0 left-0 w-[28%] border-r border-white/[0.05] bg-graphite/60">
        <span className="absolute top-[4%] left-[10%] text-[0.5rem] font-bold tracking-[0.12em] text-signal">{t("LIVE")}</span>
        {CHANNELS.map((channel, i) => {
          const isHidden = i === HIDDEN;
          const slot = hidden && i > HIDDEN ? i - 1 : i;
          return (
            <div
              key={channel.name}
              className={cn(
                "absolute right-[6%] left-[6%] flex h-[13%] items-center gap-1.5 rounded-lg px-1.5 transition-[top,opacity,scale,background-color] duration-500 ease-out-quick",
                isHidden && hovered && "bg-hover",
                isHidden && hidden && "scale-90 opacity-0",
              )}
              style={{ top: `${ROW_TOP + slot * ROW_STEP}%` }}
            >
              <Face {...channel} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-[0.625rem] font-medium text-paper">{channel.name}</span>
                <span className="truncate text-[0.5rem] text-fog">{channel.game}</span>
              </span>
              <span className="size-1 shrink-0 rounded-full bg-signal" />
            </div>
          );
        })}
        {/* Settings at the foot of the sidebar, as in the real one: lit while its card is open. */}
        <span
          className={cn(
            "absolute right-[6%] bottom-[4%] left-[6%] flex h-[11%] items-center gap-1.5 rounded-lg border-t border-white/[0.05] px-1.5 text-[0.5625rem] font-medium transition-colors duration-200",
            // The hover waits for the pointer to get there.
            settingsOpen ? "bg-signal-soft text-signal" : act === "gear" ? "bg-hover text-paper delay-[650ms]" : "text-fog",
          )}
        >
          <SettingsIcon className="size-3 shrink-0" />
          {t("Settings")}
        </span>
      </div>

      {/* The stream being watched. */}
      <div className="absolute top-[8%] right-[4%] bottom-[8%] left-[32%] overflow-hidden rounded-lg bg-black ring-1 ring-white/[0.06]">
        <div
          className="absolute -inset-1/2 opacity-60 motion-safe:animate-spin"
          style={{ animationDuration: "14s", background: `conic-gradient(from 0deg, #53fc18, #0e7a3a, #0b0b0c, #53fc18)` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
        <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-signal">nova</span>
      </div>

      {/* Settings, Hidden channels: the hidden one listed with Show, as in the real settings card. */}
      <div
        className={cn(
          "absolute top-[22%] right-[8%] left-[38%] flex flex-col gap-2 rounded-xl border border-seam-strong bg-graphite p-3 shadow-[var(--shadow-pop)] transition-[opacity,scale,translate] duration-400 ease-out-quick",
          settingsOpen ? "translate-y-0 scale-100 opacity-100" : "translate-y-2 scale-95 opacity-0",
        )}
      >
        <span className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-paper">
          <EyeOff className="size-3 text-fog" />
          {t("Hidden channels")}
        </span>
        <div className="flex items-center gap-2 rounded-lg bg-ink/60 px-2 py-1.5">
          <Face {...HIDDEN_CHANNEL} size="size-5" />
          <span className="flex-1 text-[0.625rem] font-semibold text-paper">{HIDDEN_CHANNEL.name}</span>
          <span
            className={cn(
              "rounded-md px-2 py-0.5 text-[0.5625rem] transition-colors duration-200",
              act === "show" ? "bg-hover text-paper" : "text-fog",
            )}
          >
            {t("Show")}
          </span>
        </div>
      </div>

      {/* The right-click menu, as the real one: the channel's name, Favorite, Hide. */}
      <div
        className={cn(
          "absolute top-[36%] left-[16%] flex w-[30%] flex-col rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-150 ease-out-quick origin-top-left",
          menuOpen ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0",
        )}
      >
        <span className="px-2 pt-0.5 pb-0.5 text-[0.5rem] font-semibold tracking-[0.08em] text-fog uppercase">{HIDDEN_CHANNEL.name}</span>
        <span className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.5625rem] text-mist">
          <Star className="size-2.5" />
          {t("Add to favorites")}
        </span>
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.5625rem] transition-colors duration-200",
            act === "aim" ? "bg-hover text-paper" : "text-mist",
          )}
        >
          <EyeOff className="size-2.5" />
          {t("Hide from sidebar")}
        </span>
      </div>

      {/* The pointer. */}
      <div
        className={cn(
          "absolute transition-[left,top,opacity] ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" ? "opacity-0 duration-300" : "opacity-100",
          act === "reach" || act === "gear" || act === "aimShow" ? "duration-[800ms]" : "duration-500",
        )}
        style={{ left: `${pointer.left}%`, top: `${pointer.top}%` }}
      >
        {/* The click: a ring that spreads from the tip once, mounted anew on each click. */}
        {clicking && (
          <span
            key={act}
            className="absolute -top-2 -left-2 size-4 animate-ping rounded-full ring-2 ring-signal [animation-fill-mode:forwards] [animation-iteration-count:1]"
          />
        )}
        {/* Pressed once at the start of a click act (remounted per act), not held: a held press let go later reads as one more click. */}
        <MousePointer2
          key={clicking ? act : "idle"}
          className={cn(
            "relative size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)]",
            clicking && "animate-[pointer-press_280ms_ease-out]",
          )}
        />
      </div>
    </div>
  );
}

const STEPS = ["Right-click a channel in the sidebar", "Pick Hide from sidebar", "Bring it back in Settings, Hidden channels"];

/** "Hide a channel": the right-click that leaves a channel out of the sidebar, played in a small copy of the app, with the three steps under it. */
export function HideChannelTip() {
  const open = tip.useOpen();
  const act = useActs(ACTS, open, "hide");
  if (!open) return null;
  return (
    <TipDialog
      eyebrow="New in SideKick"
      title="Hide a channel from the sidebar"
      text="Too many channels in the sidebar? Right-click one and hide it. You still follow it, it only stops taking up room."
      steps={STEPS}
      step={STEP[act]}
      onClose={tip.close}
    >
      <Demo act={act} />
    </TipDialog>
  );
}

mountLazyOverlay("hide-channel-tip", HideChannelTip);
