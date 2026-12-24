import { useEffect, useState } from "react";
import { platform } from "@/lib/platform";
import { useSettings } from "@/features/settings/settings";
import { frontPlayerNode } from "@/features/player/miniPlayer";
import { holeClipPath, shownHoles } from "@/features/player/videoHole";
import { boltPath, type Point } from "./boltPath";

/** Height of the title bar band (sidebar top and toolbar, both h-14). */
const BAND_PX = 56;
/** How long a bolt stays on screen: the length of its doom-zap animation (index.css), and a little. */
const BOLT_MS = 700;

export interface Bolt {
  id: number;
  d: string;
  /** Where in the window the sky lights up behind a bolt from above; null for one along the title bar. */
  flash: { x: number; y: number } | null;
  /** The player cut out of the lightning (playerHole), so the bolt goes behind it. */
  hole: string | null;
}

const useDoomsdayArt = () => useSettings((s) => s.theme === "doomsday" && s.themeArt);

/**
 * Home's top in the Doomsday theme: the storm key art (public/themes/doomsday/home.webp) across the page, its figure in the
 * middle, darkened at the sides where the title and countdown (ThemeBanner) stand and fading into the panel below. It scrolls
 * with the page. `data-doom-sky` tells the lightning where the sky is. Off with the pictures.
 */
export function HomeStorm() {
  if (!useDoomsdayArt()) return null;
  return (
    <div
      aria-hidden
      data-doom-sky
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 aspect-[2560/1080] min-h-[560px] [mask-image:linear-gradient(#000_60%,transparent)]"
      style={{
        background:
          "linear-gradient(90deg, rgb(7 10 9 / 0.7), rgb(7 10 9 / 0) 34%, rgb(7 10 9 / 0) 66%, rgb(7 10 9 / 0.7)), linear-gradient(180deg, rgb(7 10 9 / 0.5), transparent 22%), url(/themes/doomsday/home.webp) 50% 22% / cover no-repeat",
      }}
    />
  );
}

/**
 * The Doomsday theme's lightning: every few seconds a green bolt crackles along the title bar or, with Home's storm in view,
 * strikes down through its sky beside the figure and lights the clouds for a moment. Each bolt is drawn new, so no two match.
 * Purely decorative, over the page but behind the title bar (z-30), so it crackles behind the search and the theme's pictures;
 * none while the window is hidden or motion is reduced.
 */
export function Lightning() {
  const show = useDoomsdayArt();
  const bolts = useStrikes(show, () => ({ hole: playerHole(), ...makeBolt() }), 1600, 3800);
  if (!show || bolts.length === 0) return null;
  const hole = bolts.at(-1)?.hole;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-20" style={hole ? { clipPath: hole } : undefined}>
      <Bolts bolts={bolts} />
    </div>
  );
}

/**
 * Bolts striking while `on`: one every `gap` to `gap + spread` ms, sometimes two in a row, each gone after BOLT_MS. None while
 * the window is hidden or motion is reduced.
 */
export function useStrikes(on: boolean, make: () => Omit<Bolt, "id">, gap: number, spread: number): Bolt[] {
  const [bolts, setBolts] = useState<Bolt[]>([]);
  useEffect(() => {
    if (!on || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };
    const strike = () => {
      if (document.hidden) return;
      const bolt = { id: ++id, ...make() };
      setBolts((list) => [...list, bolt]);
      later(BOLT_MS, () => setBolts((list) => list.filter((b) => b.id !== bolt.id)));
    };
    const next = () =>
      later(gap + Math.random() * spread, () => {
        strike();
        // Now and then a second bolt right after the first, as real storms do.
        if (Math.random() < 0.2) later(140, strike);
        next();
      });
    later(Math.min(900, gap), strike);
    next();
    return () => {
      for (const timer of timers) clearTimeout(timer);
      setBolts([]);
    };
    // `make` is read when a bolt strikes; a new one each render must not restart the storm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, gap, spread]);
  return bolts;
}

/** The bolts and the flashes of the sky behind them, filling their (positioned) parent. */
export function Bolts({ bolts }: { bolts: Bolt[] }) {
  return (
    <>
      {bolts.map(
        (b) =>
          b.flash && (
            <div
              key={`sky-${b.id}`}
              className="absolute inset-0 mix-blend-screen motion-safe:animate-[doom-sky_700ms_ease-out_both]"
              style={{
                background: `radial-gradient(420px 320px at ${b.flash.x}px ${b.flash.y}px, rgb(160 255 200 / 0.42), transparent 70%)`,
              }}
            />
          ),
      )}
      <svg className="absolute inset-0 size-full overflow-visible">
        {platform !== "linux" && (
          <defs>
            <filter id="doom-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>
        )}
        {bolts.map((b) => (
          <g key={b.id} className="animate-[doom-zap_650ms_linear_both]" fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path d={b.d} stroke="#3dff8f" strokeWidth={7} opacity={0.55} filter={platform !== "linux" ? "url(#doom-glow)" : undefined} />
            <path d={b.d} stroke="#5dff9f" strokeWidth={2.4} />
            <path d={b.d} stroke="#efffF5" strokeWidth={0.9} />
          </g>
        ))}
      </svg>
    </>
  );
}

/**
 * The stream (the channel page's player or the mini player, wherever its node is) and whatever else mpv plays, cut out of the
 * lightning, so a bolt passes behind them: a clip-path of the window with the players' boxes as holes. Null when nothing plays.
 */
function playerHole(): string | null {
  const holes = shownHoles();
  const node = frontPlayerNode();
  if (node?.isConnected) {
    const p = node.getBoundingClientRect();
    const rect = { x: p.left, y: p.top, w: p.width, h: p.height };
    holes.push({ rect, radius: 0, clip: rect });
  }
  const path = holeClipPath({ w: window.innerWidth, h: window.innerHeight }, holes);
  return path === "none" ? null : path;
}

/** A bolt somewhere in the window: down through Home's sky when it is in view (40% of the time otherwise), else along the bar. */
function makeBolt(): Omit<Bolt, "id" | "hole"> {
  const r = Math.random;
  const w = window.innerWidth;
  const sky = document.querySelector("[data-doom-sky]")?.getBoundingClientRect();
  // The part of the sky still on screen, below the title bar.
  const top = Math.max(BAND_PX, sky?.top ?? 0);
  const bottom = sky ? Math.min(window.innerHeight, sky.top + sky.height * 0.55) : 0;
  if (sky && bottom - top > 160 && r() < 0.6) {
    // Beside the figure, never through it: the outer thirds of the picture.
    const x = sky.left + sky.width * (r() < 0.5 ? 0.08 + r() * 0.24 : 0.68 + r() * 0.24);
    const y = top + r() * 20;
    const end: Point = [x + (r() - 0.5) * 220, y + 140 + r() * Math.min(280, bottom - y - 140)];
    return { d: boltPath([x, y], end, 0.45), flash: { x, y: (y + end[1]) / 2 } };
  }
  const x = 120 + r() * Math.max(0, w - 520);
  const start: Point = [x, 8 + r() * (BAND_PX - 16)];
  const end: Point = [x + 160 + r() * 280, 8 + r() * (BAND_PX - 16)];
  return { d: boltPath(start, end, 0.35), flash: null };
}
