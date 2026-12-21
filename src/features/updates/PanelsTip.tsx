import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Link, MousePointer2, Search, Volume2, X } from "lucide-react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { readPersisted, writePersisted } from "@/lib/persist";
import { t } from "@/i18n";

const STORAGE_KEY = "panels-tip";

/** `alone`: played from Settings, Tips; it leads to nothing after it. */
const usePanelsTip = create<{ open: boolean; preview: boolean; alone?: boolean }>(() => ({ open: false, preview: false }));

/** Where the tip leads when it closes: the thanks for 500 users (which goes on to the other announcements), or its preview. */
function next(preview: boolean): void {
  void import("./ThanksWelcome").then((m) => (preview ? m.previewThanksWelcome() : m.offerThanksWelcome()));
}

/** After the release notes of the update that brought panels: how the middle click opens one, once. */
export async function offerPanelsTip(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  usePanelsTip.setState({ open: true, preview: false, alone: false });
}

/** Opens the tip to see how it looks; remembers nothing. */
export function previewPanelsTip(): void {
  usePanelsTip.setState({ open: true, preview: true, alone: false });
}

/** Plays the tip again on its own, from Settings; remembers nothing. */
export function playPanelsTip(): void {
  usePanelsTip.setState({ open: true, preview: true, alone: true });
}

function close(): void {
  const { preview, alone } = usePanelsTip.getState();
  usePanelsTip.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (!alone) next(preview);
}

/**
 * The demo's acts, in order, each held this long (ms): the pointer goes to a channel in the sidebar and middle-clicks it, a panel
 * opens behind the stream and the search glides aside for the strip; then it middle-clicks a name in the chat, a third panel opens;
 * it clicks the first new panel, which comes to the front; it right-clicks the last one, whose menu offers Copy link and Close
 * panel, and closes it; and it all starts over.
 */
const ACTS = [
  ["rest", 900],
  ["reach", 850],
  ["wheel", 1300],
  ["toChat", 850],
  ["wheelChat", 1300],
  ["toTab", 850],
  ["switch", 1500],
  ["toMenu", 750],
  ["menu", 1100],
  ["aimClose", 700],
  ["closed", 1400],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

/** Which of the three steps under the demo each act belongs to. */
const STEP: Record<Act, number> = {
  rest: 0,
  reach: 0,
  wheel: 0,
  toChat: 1,
  wheelChat: 1,
  toTab: 2,
  switch: 2,
  toMenu: 2,
  menu: 2,
  aimClose: 2,
  closed: 2,
  reset: 2,
};

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** The acts, one after another, round and round; with reduced motion it stays on the result. */
function useActs(running: boolean): Act {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!running || reducedMotion.matches) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % ACTS.length), ACTS[index]![1]);
    return () => clearTimeout(timer);
  }, [index, running]);
  return reducedMotion.matches ? "switch" : ACTS[index]![0];
}

/** Made-up streamers: nova is on, orbit gets opened from the sidebar, kestrel from the chat. */
const NOVA = { name: "nova", from: "#53fc18", to: "#0e7a3a", initial: "N" };
const ORBIT = { name: "orbit", from: "#9146ff", to: "#ff5ea8", initial: "O" };
const KESTREL = { name: "kestrel", from: "#f5c518", to: "#e5532d", initial: "K" };
const LUMEN = { name: "lumen", from: "#38bdf8", to: "#2563eb", initial: "L" };
const SIDEBAR = [NOVA, ORBIT, LUMEN];
const ROW_TOP = 18;
const ROW_STEP = 14;

/** The chat beside the stream; kestrel's line is the one middle-clicked. */
const CHAT = [
  { name: "pixelfox", color: "#38bdf8", text: "gg" },
  { name: "kestrel", color: "#f5c518", text: "come watch my run later" },
  { name: "mosswave", color: "#ff5ea8", text: "@kestrel when?" },
  { name: "tundra", color: "#53fc18", text: "hype" },
];

/** Where the pointer is in each act, in % of the demo. */
const POINTER: Record<Act, { left: number; top: number }> = {
  rest: { left: 52, top: 82 },
  reach: { left: 11, top: 34 },
  wheel: { left: 11, top: 34 },
  toChat: { left: 79, top: 26 },
  wheelChat: { left: 79, top: 26 },
  toTab: { left: 47, top: 6 },
  switch: { left: 47, top: 6 },
  toMenu: { left: 63, top: 6 },
  menu: { left: 63, top: 6 },
  aimClose: { left: 71, top: 26 },
  closed: { left: 71, top: 26 },
  reset: { left: 52, top: 82 },
};

/** The panels in the strip by act, and which one is in front. */
function panels(act: Act): { list: (typeof NOVA)[]; front: string } {
  const list =
    act === "rest" || act === "reach" || act === "reset"
      ? [NOVA]
      : act === "wheel" || act === "toChat" || act === "closed"
        ? [NOVA, ORBIT]
        : [NOVA, ORBIT, KESTREL];
  const orbitFront = act === "switch" || act === "toMenu" || act === "menu" || act === "aimClose" || act === "closed";
  return { list, front: orbitFront ? ORBIT.name : NOVA.name };
}

/** The panel opened in this act: it lands with a flash, as in the real strip. */
const OPENED: Partial<Record<Act, string>> = { wheel: ORBIT.name, wheelChat: KESTREL.name };

function Face({ from, to, initial, size = "size-5" }: { from: string; to: string; initial: string; size?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full text-[0.5rem] font-bold text-white", size)}
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      {initial}
    </span>
  );
}

/** A mouse seen from above with the pressed button lit: the wheel (middle) or the right one. */
function ClickMouse({ pressed, left }: { pressed: "middle" | "right" | null; left: boolean }) {
  return (
    <span
      className={cn(
        "absolute flex h-6 w-4 justify-center overflow-hidden rounded-full border-[1.5px] border-paper bg-black/70 pt-1 transition-[opacity,scale] duration-200 ease-out-quick",
        // A right click opens a menu below and to the right of the pointer: the mouse sits to its left, clear of it.
        left ? "top-0 -left-6" : "top-4 left-4",
        pressed ? "scale-100 opacity-100" : "scale-75 opacity-0",
      )}
    >
      <span className={cn("absolute top-0 right-0 h-[45%] w-1/2 transition-colors", pressed === "right" && "bg-signal")} />
      <span className={cn("relative h-1.5 w-[3px] rounded-full transition-colors", pressed === "middle" ? "bg-signal" : "bg-paper")} />
    </span>
  );
}

/** The app in miniature, playing the gesture through. */
function Demo({ act }: { act: Act }) {
  const { list, front } = panels(act);
  const strip = list.length > 1;
  const wheel = act === "wheel" || act === "wheelChat";
  // The acts that start with a click where the pointer already is.
  const clicking = wheel || act === "switch" || act === "menu" || act === "closed";
  const menuOpen = act === "menu" || act === "aimClose";
  const pointer = POINTER[act];
  const shown = front === ORBIT.name ? ORBIT : NOVA;
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      {/* The top bar: the panels' strip once there are two, and the search, which glides from the middle to the right for it. */}
      <div className="absolute inset-x-0 top-0 h-[12%] border-b border-white/[0.05]">
        <div className="absolute inset-y-[18%] left-[24%] flex w-[48%] items-center gap-[2%]">
          {strip &&
            list.map((p) => (
              <span
                key={p.name}
                className={cn(
                  "flex h-full w-[31%] items-center gap-1 rounded-md px-1.5 text-[0.5625rem] font-medium transition-colors duration-200",
                  p.name === front ? "bg-white/[0.075] text-paper ring-1 ring-white/[0.09]" : "text-fog",
                  OPENED[act] === p.name && "motion-safe:animate-[tab-in_260ms_var(--ease-out-quick),tab-land_700ms_260ms_ease-out]",
                )}
              >
                <Face {...p} size="size-3" />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.name === front && <Volume2 className="size-2.5 shrink-0 text-signal" />}
              </span>
            ))}
        </div>
        <span
          className="absolute inset-y-[22%] flex w-[22%] items-center gap-1 rounded-md bg-white/[0.05] px-1.5 text-[0.5rem] text-fog ring-1 ring-white/[0.06] transition-[left] duration-500 ease-out-quick"
          style={{ left: strip ? "75%" : "39%" }}
        >
          <Search className="size-2.5 shrink-0" />
          {t("Search")}
        </span>
      </div>

      {/* The sidebar: orbit is the one middle-clicked. */}
      <div className="absolute top-[12%] bottom-0 left-0 w-[21%] border-r border-white/[0.05] bg-graphite/60">
        {SIDEBAR.map((channel, i) => (
          <div
            key={channel.name}
            className={cn(
              "absolute right-[6%] left-[6%] flex h-[12%] items-center gap-1.5 rounded-lg px-1.5 transition-colors duration-200",
              channel === ORBIT && (act === "reach" || act === "wheel") && "bg-hover",
            )}
            style={{ top: `${ROW_TOP - 12 + i * ROW_STEP}%` }}
          >
            <Face {...channel} />
            <span className="min-w-0 flex-1 truncate text-[0.5625rem] font-medium text-paper">{channel.name}</span>
            <span className="size-1 shrink-0 rounded-full bg-signal" />
          </div>
        ))}
      </div>

      {/* The stream in front: it stays on nova while the new panels open behind it, and turns to orbit when that one is clicked. */}
      <div className="absolute top-[17%] right-[27%] bottom-[6%] left-[24%] overflow-hidden rounded-lg bg-black ring-1 ring-white/[0.06]">
        <div
          className="absolute -inset-1/2 opacity-60 transition-[background] duration-500 motion-safe:animate-spin"
          style={{ animationDuration: "14s", background: `conic-gradient(from 0deg, ${shown.from}, ${shown.to}, #0b0b0c, ${shown.from})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
        <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-signal">
          {shown.name}
        </span>
      </div>

      {/* The chat: a name in it (or an @mention) middle-clicked opens that channel too. */}
      <div className="absolute top-[17%] right-[2%] bottom-[6%] w-[23%] overflow-hidden rounded-lg bg-graphite/60 px-2 pt-2 ring-1 ring-white/[0.05]">
        {CHAT.map((line) => (
          <p key={line.name} className="mb-1.5 text-[0.5rem] leading-snug text-mist">
            <span
              className={cn(
                "rounded-sm font-semibold transition-colors duration-200",
                line.name === "kestrel" && (act === "toChat" || act === "wheelChat") && "bg-white/[0.12] underline",
              )}
              style={{ color: line.color }}
            >
              {line.name}
            </span>
            : {line.text}
          </p>
        ))}
      </div>

      {/* A panel's right-click menu, as the real one: its name, Copy link, Close panel. */}
      <div
        className={cn(
          "absolute top-[10%] left-[63%] flex w-[26%] origin-top-left flex-col rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] transition-[opacity,scale] duration-150 ease-out-quick",
          menuOpen ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0",
        )}
      >
        <span className="px-2 pt-0.5 pb-0.5 text-[0.5rem] font-semibold tracking-[0.08em] text-fog uppercase">{KESTREL.name}</span>
        <span className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.5625rem] text-mist">
          <Link className="size-2.5" />
          {t("Copy link")}
        </span>
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.5625rem] transition-colors duration-200",
            act === "aimClose" ? "bg-hover text-paper" : "text-mist",
          )}
        >
          <X className="size-2.5" />
          {t("Close panel")}
        </span>
      </div>

      {/* The pointer, with the mouse's pressed button shown on a middle or right click. */}
      <div
        className={cn(
          "absolute transition-[left,top,opacity] ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" ? "opacity-0 duration-300" : "opacity-100",
          act === "reach" || act === "toChat" || act === "toTab" ? "duration-[800ms]" : "duration-500",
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
        <ClickMouse pressed={wheel ? "middle" : act === "menu" ? "right" : null} left={menuOpen} />
      </div>
    </div>
  );
}

const STEPS = [
  "Click a channel with the mouse wheel: it opens in a new panel",
  "In chat too: a name or an @mention",
  "Switch panels at the top; right-click one to copy its link or close it",
];

/** "Panels": the middle click that opens a channel in a new panel, played in a small copy of the app, with the three steps under it. */
export function PanelsTip() {
  const open = usePanelsTip((s) => s.open);
  const act = useActs(open);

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
      aria-label={t("Open channels in panels")}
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
            {t("Open channels in panels")}
          </h2>
          <p className="mt-2 max-w-[58ch] text-[0.875rem] leading-relaxed text-mist">
            {t(
              "Like tabs in a browser: click with the mouse wheel and the channel opens in a new panel, while the stream you're watching keeps playing. Up to four streams and their chats stay loaded.",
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
        <div className="flex justify-end border-t border-seam pt-5">
          <Button variant="primary" onClick={close} className="shrink-0 px-6">
            {t("Got it")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("panels-tip", PanelsTip);
