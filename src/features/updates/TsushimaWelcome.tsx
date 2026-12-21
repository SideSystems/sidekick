import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { readPersisted, writePersisted } from "@/lib/persist";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useLogoPlace } from "@/features/home/TsushimaFold";
import { t } from "@/i18n";
import { TsushimaArt } from "@/app/TsushimaScene";
import { inkDrops, leafFall, slash } from "./slash";
import slashUrl from "./samurai3.mp3?url";

const STORAGE_KEY = "tsushima-welcome";

/**
 * The opening, act by act, in ms: the screen goes dark, a leaf swings down through it and all but stops, a blade cuts the leaf
 * and the dark, everything holds still for a breath, and the halves slide apart over the announcement. A click or a key skips it.
 */
const ACTS = [
  ["dark", 700],
  ["fall", 3200],
  ["cut", 800],
  ["part", 1900],
  ["open", 0],
] as const;
type Act = (typeof ACTS)[number][0];
const FALL_MS = ACTS[1][1];
/** The sound of the blade swells for this long before it strikes, so it starts that much ahead of the cut. */
const SOUND_LEAD_MS = 200;
const SOUND_VOLUME = 0.6;
/** The dark waits for the pictures behind it, but no longer than this. */
const LOAD_MS = 2500;
const LEAVE_MS = 600;

/** Open, whether this is only a preview (nothing remembered or changed), and whether it is fading out. */
const useTsushima = create<{ open: boolean; preview: boolean; leaving: boolean }>(() => ({ open: false, preview: false, leaving: false }));
/** Played on its own from the theme picker: it closes without going on to the next announcement. */
let solo = false;

/** Where it leads when it closes: the Discord invite after an update, its preview after a preview. */
function next(preview: boolean): void {
  void import("./DiscordWelcome").then((m) => (preview ? m.previewDiscordWelcome() : m.offerDiscordWelcome()));
}

/**
 * Right after the release notes of the update that brought the Ghost of Tsushima theme: its announcement, once, whatever theme
 * is on (it is not the default, so this is where people hear of it). Anyone who already saw it goes straight on.
 */
export async function offerTsushimaWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useTsushima.setState({ open: true, preview: false, leaving: false });
}

/** Opens the announcement to see how it looks; remembers and changes nothing. `alone`, from the theme picker: for real (its buttons switch the theme), with nothing after it. */
export function previewTsushimaWelcome(alone = false): void {
  solo = alone;
  useTsushima.setState({ open: true, preview: !alone, leaving: false });
}

/** `theme`: what to switch to on the way out, or null to leave the look as it is. */
function close(theme: "tsushima" | "kick" | null): void {
  const { preview, leaving } = useTsushima.getState();
  if (leaving) return;
  if (!preview) {
    if (theme) updateSettings(theme === "tsushima" ? { theme, themeArt: true } : { theme });
    void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  }
  // It fades into the app: with the theme just turned on, into the same picture on Home.
  useTsushima.setState({ leaving: true });
  setTimeout(() => {
    useTsushima.setState({ open: false });
    if (solo) solo = false;
    else next(preview);
  }, LEAVE_MS);
}

export function TsushimaWelcome() {
  const open = useTsushima((s) => s.open);
  return open ? createPortal(<Announcement />, document.body) : null;
}

/** The pictures and lettering the dark parts over. */
function loadScene(): Promise<unknown> {
  return Promise.all([
    ...["scene.jpg", "jin.webp", "logo.webp", "leaves.webp"].map((file) => {
      const img = new Image();
      img.src = `/themes/tsushima/${file}`;
      return img.decode().catch(() => undefined);
    }),
    document.fonts.load('700 1em "Libre Baskerville"', "ě").catch(() => undefined),
  ]);
}

/** The theme's own button red and nearly square corners, and the unit its art is laid out in (index.css), whatever theme is on. */
const THEME = {
  "--art": "max(100vw / 1600, 100vh / 900)",
  "--color-signal": "#b3160f",
  "--color-signal-hover": "#cc2319",
  "--color-signal-dim": "#7d0f0a",
  "--color-signal-ink": "#ffffff",
  "--radius-lg": "4px",
} as CSSProperties;

function useActs(): [Act, () => void] {
  const [at, setAt] = useState(() => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? ACTS.length - 1 : 0));
  const act = ACTS[at]![0];
  useEffect(() => {
    const ms = ACTS[at]![1];
    if (!ms) return;
    let live = true;
    const wait = (time: number) => new Promise((done) => setTimeout(done, time));
    const ready = act === "dark" ? Promise.race([loadScene(), wait(LOAD_MS)]) : null;
    void Promise.all([wait(ms), ready]).then(() => live && setAt(at + 1));
    return () => {
      live = false;
    };
  }, [at, act]);
  return [act, () => setAt(ACTS.length - 1)];
}

/**
 * "Ghost of Tsushima" over the whole window: the theme's key art with its leaves falling, the logo where Home has it, and the
 * news at the foot. With the theme already on it offers the way back to Kick green; otherwise it offers to turn it on.
 */
function Announcement() {
  const on = useSettings((s) => s.theme === "tsushima");
  const leaving = useTsushima((s) => s.leaving);
  const logo = useLogoPlace();
  const [act, skip] = useActs();
  const opening = act !== "open";
  // The theme may turn on as this fades out; what it says stays.
  const [wasOn] = useState(on);

  useEffect(() => {
    if (act !== "fall") return;
    const sound = new Audio(slashUrl);
    sound.volume = SOUND_VOLUME;
    const timer = setTimeout(() => void sound.play().catch(() => undefined), FALL_MS - SOUND_LEAD_MS);
    // Skipped before the blade came: no sound. Once it plays, it rings out.
    return () => clearTimeout(timer);
  }, [act]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") return;
      // Nothing behind it hears the keys, and the one that skips the opening does only that.
      event.stopPropagation();
      if (opening) {
        event.preventDefault();
        // Not the key still held from closing the release notes.
        if (!event.repeat) skip();
        return;
      }
      if (event.key === "Escape") close(null);
      if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) close(wasOn ? null : "tsushima");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [opening, skip, wasOn]);

  /** The words come in as the dark parts. */
  const enter = (delay: number): CSSProperties => ({ animationDelay: `${delay}ms` });
  const ENTER = "motion-safe:animate-[cut-words_700ms_var(--ease-out-quick)_both]";
  const shown = act === "part" || act === "open";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ghost of Tsushima"
      onClick={opening ? skip : undefined}
      className={cn(
        "fixed inset-0 z-[190] overflow-hidden transition-opacity duration-[600ms]",
        leaving && "pointer-events-none opacity-0",
      )}
      style={THEME}
    >
      {act !== "dark" && (
        <div className="absolute inset-0 isolate overflow-hidden bg-[#09090a]">
          {/* The camera settles as the dark parts, a little longer than that takes. */}
          <div
            className={cn("absolute inset-0 isolate", shown && "motion-safe:animate-[cut-push_3200ms_cubic-bezier(0.2,0.6,0.2,1)_both]")}
          >
            <TsushimaArt leaves />
          </div>
          <div className="absolute inset-0 bg-[linear-gradient(transparent_38%,rgb(9_9_10/0.82)_66%,#09090a_90%)]" />
          <img src="/themes/tsushima/logo.webp" alt="Ghost of Tsushima" draggable={false} className="absolute min-w-[120px]" style={logo} />
          {shown && (
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-5 pr-10 pb-9" style={{ paddingLeft: logo.left }}>
              <div className={cn("flex flex-col gap-2", ENTER)} style={enter(900)}>
                <h2 className="font-[Libre_Baskerville,Georgia,serif] text-[2.25rem] leading-tight font-bold text-[#f4f1ec] [text-shadow:0_2px_20px_rgb(0_0_0/0.7)]">
                  {t("The wind carries a new theme")}
                </h2>
                <p className="text-base text-[#d0cdc8]">
                  {wasOn ? t("SideKick now wears Ghost of Tsushima, and it is on:") : t("SideKick can now wear Ghost of Tsushima:")}
                </p>
              </div>
              <ul className={cn("grid max-w-[900px] grid-cols-3 gap-x-8", ENTER)} style={enter(1050)}>
                {[
                  t("Maple leaves falling around Jin, catching fire on the way"),
                  t("A Home page laid out anew over the key art"),
                  t("Brush strokes, black ink and its own lettering"),
                ].map((line) => (
                  <li key={line} className="border-t-2 border-[#b3160f] pt-2.5 text-[0.8125rem] leading-snug text-[#f4f1ec]">
                    {line}
                  </li>
                ))}
              </ul>
              <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-1", ENTER)} style={enter(1200)}>
                <p className="text-xs text-[#a9a6a1]">{t("You can switch it off any time in Settings, General, Appearance.")}</p>
                <div className="flex shrink-0 gap-2">
                  {/* Whatever theme they have stays; with this one already on, there is nothing to keep. */}
                  {!wasOn && (
                    <Button variant="ghost" onClick={() => close(null)}>
                      {t("Keep my current theme")}
                    </Button>
                  )}
                  <Button variant="primary" onClick={() => close(wasOn ? null : "tsushima")} className="px-6">
                    {wasOn ? t("Let's go") : t("Turn on the theme")}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {opening && <Dark act={act} />}
    </div>
  );
}

/** The dark over the announcement, whole until the blade comes, then two halves sliding off along the cut, the leaf's halves falling between. */
function Dark({ act }: { act: Act }) {
  const cut = useMemo(() => slash(window.innerWidth, window.innerHeight), []);
  const drops = useMemo(() => inkDrops(cut.length), [cut]);
  const parting = act === "part";
  const severed = act === "cut" || parting;
  /** A box lying along the cut, its left end at the top right, where the blade comes in. */
  const along = (length: number, height: number): CSSProperties => ({
    width: cut.length * length,
    height,
    marginLeft: (cut.length * -length) / 2,
    marginTop: height / -2,
    transform: `rotate(${cut.angle}deg)`,
  });
  const halves = [
    {
      clipPath: cut.left,
      slip: { "--slip-x": "-8px", "--slip-y": "12px", "--part-x": "-105vw", "--part-y": "45vh" },
      fall: ["-7vmin", "-70deg"],
    },
    {
      clipPath: cut.right,
      slip: { "--slip-x": "8px", "--slip-y": "-12px", "--part-x": "105vw", "--part-y": "-45vh" },
      fall: ["8vmin", "55deg"],
    },
  ].map((half, i) => ({ ...half, clipPath: severed ? half.clipPath : undefined, shown: severed || i === 0 }));
  return (
    <div aria-hidden className="absolute inset-0 animate-[fade-in_500ms_ease-out]">
      <div className={cn("absolute inset-0", act === "cut" && "animate-[cut-shake_260ms_linear]")}>
        {halves.map(
          ({ clipPath, slip, shown }, i) =>
            shown && (
              <div
                key={i}
                // The shadow carries the sheet past the screen (slash.ts).
                className={cn(
                  "absolute inset-0 bg-[#050505] shadow-[0_0_0_55vmax_#050505]",
                  parting && "animate-[cut-part_1900ms_both] will-change-transform",
                )}
                style={{ ...slip, clipPath } as CSSProperties}
              >
                {/* Faint moonlight behind the leaf. */}
                <div className="absolute inset-0 bg-[radial-gradient(closest-side,rgb(150_160_180/0.13),transparent)]" />
                {severed && (
                  <div
                    className="absolute top-1/2 left-1/2 [clip-path:polygon(0_48%,30%_14%,60%_0,100%_0,100%_100%,60%_100%,30%_84%,0_52%)]"
                    style={along(1, 46)}
                  >
                    <div className="size-full origin-left animate-[cut-ink_200ms_80ms_cubic-bezier(0.2,0.7,0.3,1)_both] brightness-[0.8] bg-[url(/themes/tsushima/ink_red.webp)] bg-[length:100%_100%]" />
                  </div>
                )}
              </div>
            ),
        )}
        {act === "cut" && <div className="absolute -inset-5 animate-[cut-impact_110ms_step-end_both] bg-[#a8130c]" />}
        {severed && (
          <div className={cn("absolute top-1/2 left-1/2 transition-opacity duration-500", parting && "opacity-0")} style={along(0, 0)}>
            {drops.map((drop, i) => (
              <div
                key={i}
                className="absolute animate-[cut-drop_1100ms_60ms_cubic-bezier(0.05,0.8,0.2,1)_both] rounded-[60%_40%_40%_60%] bg-[#a3130d]"
                style={
                  {
                    left: drop.x,
                    top: drop.y,
                    width: drop.width,
                    height: drop.height,
                    rotate: `${drop.turn}deg`,
                    "--drop-x": `${drop.dx}px`,
                    "--drop-y": `${drop.dy}px`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        )}
        {act !== "dark" &&
          halves.map(({ clipPath, fall, shown }, i) => (
            <div
              key={i}
              className={cn(
                "absolute inset-0",
                !shown && "invisible",
                parting && "animate-[cut-leaf-half_1500ms_cubic-bezier(0.45,0,0.9,0.6)_both]",
              )}
              style={{ clipPath, "--fall-x": fall[0], "--fall-turn": fall[1] } as CSSProperties}
            >
              <div className={cn("absolute inset-0", act === "cut" && "animate-[cut-silhouette_110ms_step-end]")}>
                <FallingLeaf />
              </div>
            </div>
          ))}
        {/* The blade's light: an arc that runs down the cut, seen through a window with soft ends. The two move against each other, so the arc stays put. */}
        {severed && (
          <div className="absolute top-1/2 left-1/2" style={along(1.25, 150)}>
            <div className="size-full animate-[cut-blade_360ms_both] [mask-image:linear-gradient(90deg,transparent,#000_40%,#000_60%,transparent)]">
              <svg
                viewBox="0 0 1000 100"
                preserveAspectRatio="none"
                className="size-full animate-[cut-blade_360ms_both] [--from:100%] [--to:-100%]"
              >
                <path d="M0 50 Q500 8 1000 50 Z" fill="#fff" opacity={0.22} />
                <path d="M0 50 Q540 4 1000 50 Q520 20 0 50" fill="#fff" />
                <path d="M0 50 Q500 47 1000 50 Q500 53 0 50" fill="#fff" />
              </svg>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The leaf in the middle of the screen, falling there as it appears (slash.ts). */
function FallingLeaf() {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const plate = body.current!.firstElementChild!.firstElementChild!;
    const frames = leafFall();
    const play = (element: Element, keyframes: Keyframe[]) => element.animate(keyframes, { duration: FALL_MS, fill: "both" });
    play(body.current!, frames.body);
    play(plate, frames.plate);
    frames.halves.forEach((half, side) => play(plate.children[side]!, half));
  }, []);
  // The stem, where the leaf folds, is at 49% of its picture; each half is as wide as the leaf, with the other one clipped away.
  const half = "absolute inset-0 origin-[49%_50%] bg-[url(/themes/tsushima/leaves.webp)] bg-[length:500%_600%]";
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div ref={body}>
        <div className="size-52 [perspective:900px]">
          <div className="relative size-full [transform-style:preserve-3d]">
            <div className={cn(half, "[clip-path:inset(0_50.8%_0_0)]")} />
            <div className={cn(half, "[clip-path:inset(0_0_0_48.8%)]")} />
          </div>
        </div>
      </div>
    </div>
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("tsushima-welcome", TsushimaWelcome);
