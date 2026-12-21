import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { LeafFall } from "./leafFall";
import { holeClip, useHoleClip } from "@/features/player/videoHole";

/** The theme with its pictures on. */
export const useTsushimaArt = () => useSettings((s) => s.theme === "tsushima" && s.themeArt);

/** Scrolled this far, Home has covered the key art with ink. */
const INKED_PX = 420;
/** How dark the art is on every other page: behind a panel, and on the stream pages, where text and chat stand right on it. */
const shadeFor = (location: string) => (location === "/" ? 0 : /^\/(c|t|multi)(\/|$)/.test(location) ? 0.96 : 0.72);
/** How long the art takes to darken, or to come back, from one page to the next. */
const FADE_MS = 600;

/** The shade over the art and its leaves, set straight from Home's scrolling: no render for each step of the wheel. */
let shade: HTMLElement | null = null;
let ink = 0;
const inked = () => ink === 1;
const open = () => false;

/** Home's scrolling: ink runs over the picture as the streams come up. */
export function inkScene(scrollTop: number): void {
  setInk(Math.min(1, scrollTop / INKED_PX), 0);
}

function setInk(value: number, ms: number): void {
  ink = value;
  if (!shade) return;
  shade.style.transition = ms ? `opacity ${ms}ms ease-in-out` : "none";
  shade.style.opacity = String(ink);
}

/**
 * The theme's key art filling its positioned, isolated parent: the scene, with the samurai as a layer of his own for leaves to
 * pass behind. `covered`: whether something hides it now, so only the leaves in front are drawn. `underVideo`: it is the window's
 * backdrop, under the native player's video, so every layer is cut around it (videoHole.ts); not in the announcement.
 */
export function TsushimaArt({
  leaves,
  covered = open,
  underVideo = false,
}: {
  leaves: boolean;
  covered?: () => boolean;
  underVideo?: boolean;
}) {
  const back = useRef<HTMLCanvasElement>(null);
  const mid = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const clipBack = useHoleClip(back);
  const clipMid = useHoleClip(mid);
  const clipFront = useHoleClip(front);
  const attachBack = underVideo ? clipBack : back;
  const attachMid = underVideo ? clipMid : mid;
  const attachFront = underVideo ? clipFront : front;
  const attachLayer = underVideo ? holeClip : undefined;
  // Told to go, the leaves fade out first and only then stop.
  const [falling, setFalling] = useState(leaves);
  useEffect(() => {
    if (leaves) return setFalling(true);
    const timer = setTimeout(() => setFalling(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [leaves]);
  useEffect(() => {
    if (!falling) return;
    const fall = new LeafFall({ back: back.current, mid: mid.current, front: front.current }, covered);
    return () => fall.stop();
  }, [falling, covered]);
  const layer = "pointer-events-none absolute inset-0 -z-10 size-full";
  const canvas = cn(layer, "transition-opacity duration-[600ms] motion-safe:animate-[fade-in_600ms_ease-out]", !leaves && "opacity-0");
  return (
    <>
      {/* Both from the top left, as leafFall.ts places the leaves. */}
      <div ref={attachLayer} aria-hidden className={cn(layer, "bg-[url(/themes/tsushima/scene.jpg)] bg-cover")} />
      {falling && <canvas ref={attachBack} aria-hidden className={canvas} />}
      <div ref={attachLayer} aria-hidden className={cn(layer, "bg-[url(/themes/tsushima/jin.webp)] bg-cover")} />
      {falling && <canvas ref={attachMid} aria-hidden className={canvas} />}
      {/* Over the page and the title bar (z-30), under the mini player (z-40) and the dialogs. */}
      {falling && <canvas ref={attachFront} aria-hidden className={cn(canvas, "z-[35]")} />}
    </>
  );
}

/**
 * The Ghost of Tsushima theme behind the whole window: its key art with the leaves falling through it on Home, the still art
 * under dark ink on the other pages, where a stream or a chat is what matters. The sidebar's brush stroke is here too.
 */
export function TsushimaScene() {
  const [location] = useLocation();
  const expanded = useSettings((s) => s.sidebarExpanded);
  const home = location === "/";
  const shadeRef = useRef<HTMLDivElement>(null);
  const attachShade = useHoleClip(shadeRef);
  // Before the first paint and at once then (the app starting, the end of fullscreen): the bright art would flash otherwise.
  const shown = useRef(false);
  useLayoutEffect(() => {
    shade = shadeRef.current;
    setInk(shadeFor(location), shown.current ? FADE_MS : 0);
    shown.current = true;
    return () => {
      shade = null;
    };
  }, [location]);
  return (
    <>
      <TsushimaArt leaves={home} covered={inked} underVideo />
      <div ref={attachShade} aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-ink opacity-0" />
      <div
        ref={holeClip}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[110px] bg-gradient-to-b from-ink/80 via-ink/50 via-45% to-transparent"
      />
      {/* The sidebar's ground: a black brush stroke with a dry, ragged edge reaching past the sidebar. Over Home's page, under the others'. */}
      <div
        ref={holeClip}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-200 ease-out-quick motion-reduce:transition-none",
          home ? "z-10" : "-z-10",
          expanded ? "w-[306px]" : "w-[130px]",
        )}
        style={{
          background:
            "url(/themes/tsushima/ink_rail.webp) 100% 0 / 290px 100% no-repeat, linear-gradient(90deg, var(--color-ink) calc(100% - 92px), transparent calc(100% - 70px))",
        }}
      />
    </>
  );
}
