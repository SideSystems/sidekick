import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { AshFall } from "./metroAsh";
import { holeClip, useHoleClip } from "@/features/player/videoHole";

/** The theme with its pictures on. */
export const useMetroArt = () => useSettings((s) => s.theme === "metro" && s.themeArt);

/** Scrolled this far, Home has covered the key art. */
const COVERED_PX = 420;
/** How dark the art is on every other page: behind a panel, and on the stream pages, where text and chat stand right on it. */
const shadeFor = (location: string) => (location === "/" ? 0 : /^\/(c|t|multi)(\/|$)/.test(location) ? 0.96 : 0.74);
const FADE_MS = 600;

/** The shade over the art, set straight from Home's scrolling: no render for each step of the wheel. */
let shade: HTMLElement | null = null;
let dark = 0;
const covered = () => dark === 1;
const open = () => false;

/** Home's scrolling: the dark comes over the picture as the streams come up. */
export function shadeMetro(scrollTop: number): void {
  setDark(Math.min(1, scrollTop / COVERED_PX), 0);
}

function setDark(value: number, ms: number): void {
  dark = value;
  if (!shade) return;
  shade.style.transition = ms ? `opacity ${ms}ms ease-in-out` : "none";
  shade.style.opacity = String(dark);
}

/**
 * The theme's key art filling its positioned, isolated parent, with snow, embers and chips of the soldier's shoulder flying
 * through it (metroAsh.ts). `covered`: whether something hides it now, so only what is in front is drawn. `underVideo`: it is the
 * window's backdrop, under the native player's video, so every layer is cut around it (videoHole.ts); not in the announcement.
 */
export function MetroArt({
  ash,
  covered: hidden = open,
  underVideo = false,
}: {
  ash: boolean;
  covered?: () => boolean;
  underVideo?: boolean;
}) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const clipBack = useHoleClip(back);
  const clipFront = useHoleClip(front);
  // Told to go, the particles fade out first and only then stop.
  const [falling, setFalling] = useState(ash);
  useEffect(() => {
    if (ash) return setFalling(true);
    const timer = setTimeout(() => setFalling(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [ash]);
  useEffect(() => {
    if (!falling) return;
    const fall = new AshFall({ back: back.current, front: front.current }, hidden);
    return () => fall.stop();
  }, [falling, hidden]);
  const layer = "pointer-events-none absolute inset-0 -z-10 size-full";
  const canvas = cn(layer, "transition-opacity duration-[600ms] motion-safe:animate-[fade-in_600ms_ease-out]", !ash && "opacity-0");
  return (
    <>
      {/* From the top left, as metroAsh.ts places the particles. */}
      <div ref={underVideo ? holeClip : undefined} aria-hidden className={cn(layer, "bg-[url(/themes/metro/scene.jpg)] bg-cover")} />
      {falling && <canvas ref={underVideo ? clipBack : back} aria-hidden className={canvas} />}
      {/* Over the page and the title bar (z-30), under the mini player (z-40) and the dialogs. */}
      {falling && <canvas ref={underVideo ? clipFront : front} aria-hidden className={cn(canvas, "z-[35]")} />}
    </>
  );
}

/**
 * The Metro 2039 theme behind the whole window: its key art with the particles on Home, the still art under a dark shade on the
 * other pages, where a stream or a chat is what matters.
 */
export function MetroScene() {
  const [location] = useLocation();
  const expanded = useSettings((s) => s.sidebarExpanded);
  const home = location === "/";
  const shadeRef = useRef<HTMLDivElement>(null);
  const attachShade = useHoleClip(shadeRef);
  // Before the first paint and at once then (the app starting, the end of fullscreen): the bright art would flash otherwise.
  const shown = useRef(false);
  useLayoutEffect(() => {
    shade = shadeRef.current;
    setDark(shadeFor(location), shown.current ? FADE_MS : 0);
    shown.current = true;
    return () => {
      shade = null;
    };
  }, [location]);
  return (
    <>
      <MetroArt ash={home} covered={covered} underVideo />
      <div ref={attachShade} aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-ink opacity-0" />
      <div
        ref={holeClip}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[110px] bg-gradient-to-b from-ink/80 via-ink/50 via-45% to-transparent"
      />
      {/* The sidebar's ground: solid dark, the colour of the page below Home's art, so the two meet with no seam, fading out past it
          over the art. Over Home's page, which scrolls under it, and under the others'. */}
      <div
        ref={holeClip}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-200 ease-out-quick motion-reduce:transition-none",
          home ? "z-10" : "-z-10",
          expanded ? "w-[300px]" : "w-[124px]",
        )}
        style={{ background: "linear-gradient(90deg, var(--color-ink) calc(100% - 60px), transparent)" }}
      />
    </>
  );
}
