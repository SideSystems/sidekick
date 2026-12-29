import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useSettings } from "@/features/settings/settings";
import { createBoxLight } from "./boxLight";
import type { BoxPhase } from "./BoxOpening";
import { createBoxSounds, type BoxSounds } from "./boxSounds";
import { frameAt, SHOW, type ShowFrame } from "./boxShow";
import { CardPreview } from "./CardPreview";
import { RARITY } from "./LookEditor";
import { DEFAULT_LOOK, PALETTES, wear, type LookPiece } from "./looks";
import type { MySupport } from "./mySupport";
import { BAND, HEART_TIP, LEFT, RIGHT } from "./SupporterHeart";
import type { Supporter } from "./supporters";

/** The light gathers at least this long, however fast the server is. */
const GATHER_MS = 850;

type Rgb = [number, number, number];
/** Light adds up without gamma, so the colours go in darker than they are written. */
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 1.8) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as Rgb;

/** The heart that holds the piece, the light around it and the card that comes out. One clock moves all of it. */
export function BoxStage(props: {
  me: MySupport;
  preview: Supporter;
  name: string;
  avatarUrl: string | null;
  phase: BoxPhase;
  piece: LookPiece | null;
  muted: boolean;
  onDone(): void;
  /** The words above. */
  children: ReactNode;
}): ReactElement {
  const { me, preview, name, avatarUrl, phase, piece, children } = props;
  const look = me.look ?? DEFAULT_LOOK;
  const { a, b } = PALETTES[look.palette];
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const heart = useRef<SVGSVGElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const skip = useRef(() => {});
  const sounds = useRef<BoxSounds | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    sounds.current = createBoxSounds();
    return () => sounds.current?.dispose();
  }, []);
  const volume = useSettings((s) => s.caseVolume);
  useEffect(() => sounds.current?.applyVolume(), [props.muted, volume]);

  useEffect(() => {
    const light = canvas.current && createBoxLight(canvas.current);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const colors = { a: rgb(a), b: rgb(b) };
    const levels = [mix(colors.a, colors.b, 0.5), ...(["rare", "epic", "legendary"] as const).map((rarity) => rgb(RARITY[rarity].color))];
    const begun = performance.now();
    let asked: number | null = null;
    let known: number | null = null;
    let request = 0;
    let last = begun;
    let spin = 0;
    const lean = { x: 0, y: 0, toX: 0, toY: 0 };
    const onMove = (event: PointerEvent) => {
      lean.toX = (event.clientX / window.innerWidth - 0.5) * 2;
      lean.toY = (event.clientY / window.innerHeight - 0.5) * 2;
    };
    skip.current = () => {
      const { phase: on, piece: got } = latest.current;
      if (on !== "playing" || !got?.rarity || known === null) return;
      const { suck } = SHOW;
      const now = performance.now();
      if (now - known >= suck) return;
      known = now - suck;
      sounds.current?.play(got.rarity, suck);
    };

    const frame = () => {
      request = requestAnimationFrame(frame);
      const { phase: on, piece: got, onDone } = latest.current;
      const now = performance.now();
      if (on === "sealed") {
        if (asked !== null) sounds.current?.stop();
        asked = known = null;
      } else if (on === "asking") {
        if (asked === null || known !== null) sounds.current?.begin();
        asked ??= now;
        // The next box: the last card is gone.
        if (known !== null) {
          asked = now;
          known = null;
        }
      } else if (known === null) {
        const rest = asked === null ? 0 : Math.max(0, GATHER_MS - (now - asked));
        known = on === "shown" ? now - SHOW.end : now + rest;
        if (on === "playing") sounds.current?.play(got?.rarity ?? "common", now - known);
      }
      const rarity = got?.rarity ?? "common";
      const since = known === null ? null : Math.max(0, now - known);
      const at = frameAt(known === null ? null : rarity, asked === null ? null : now - asked, since);
      if (on === "playing" && since !== null && since >= SHOW.end) onDone();

      spin += at.charge * Math.min(0.1, (now - last) / 1000);
      last = now;

      const power = ["common", "rare", "epic", "legendary"].indexOf(rarity) / 3;
      const time = (now - begun) / 1000;
      const low = Math.floor(at.level);
      const glow = mix(levels[low]!, levels[Math.min(3, low + 1)]!, at.level - low);
      const rect = stage.current!.getBoundingClientRect();
      const shake = still || at.burst < 0 ? 0 : 13 * (0.4 + power) * Math.exp(-at.burst * 6);
      const dx = shake * Math.sin(now * 0.071);
      const dy = shake * Math.cos(now * 0.093);
      light?.draw({
        ...at,
        ...colors,
        glow,
        power,
        time: still ? 0 : time,
        spin: still ? 0 : spin,
        center: [rect.left + rect.width / 2 + dx, rect.top + rect.height / 2 + dy],
      });
      moveHeart(heart.current!, at, still ? 0 : time);
      lean.x += (lean.toX - lean.x) * 0.08;
      lean.y += (lean.toY - lean.y) * 0.08;
      moveCard(card.current, flash.current, at, { x: still ? 0 : lean.x, y: still ? 0 : lean.y, dx, dy });
    };
    window.addEventListener("pointermove", onMove);
    frame();
    return () => {
      cancelAnimationFrame(request);
      window.removeEventListener("pointermove", onMove);
      light?.dispose();
    };
  }, [a, b]);

  return (
    <>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
      <div className="pointer-events-none relative z-10 flex h-24 flex-col items-center justify-end text-center" aria-live="polite">
        {children}
      </div>
      <div
        ref={stage}
        className={cn("relative grid h-[380px] w-[480px] max-w-full place-items-center", phase === "playing" && "cursor-pointer")}
        style={{ perspective: 1100 }}
        onClick={() => skip.current()}
      >
        <svg
          ref={heart}
          viewBox="0 0 24 24"
          fill="none"
          strokeLinecap="round"
          strokeWidth={BAND}
          aria-hidden
          className="absolute size-[210px] overflow-visible will-change-transform"
        >
          <mask id="box-fold" maskUnits="userSpaceOnUse" x="-30" y="-30" width="84" height="84">
            <rect x="-30" y="-30" width="84" height="84" fill="#fff" />
            <path data-band="right" d={RIGHT} stroke="#000" strokeWidth={BAND + 2.2} />
          </mask>
          <g mask="url(#box-fold)">
            <path data-band="left" d={LEFT} stroke={a} />
          </g>
          <path data-band="right" d={RIGHT} stroke={b} />
        </svg>
        {piece && (
          <div ref={card} className="opacity-0 will-change-transform" key={piece.id}>
            <CardPreview supporter={{ ...preview, look: wear(look, piece) }} name={name} avatarUrl={avatarUrl} scale={1} />
            <div ref={flash} aria-hidden className="pointer-events-none absolute inset-0 rounded-[18px] bg-white" />
          </div>
        )}
      </div>
    </>
  );
}

/** Shakes under the light, opens at its tip like a folded paper and is drawn into the dark. */
function moveHeart(heart: SVGSVGElement, at: ShowFrame, time: number): void {
  const kick = Math.exp(-at.pulse * 9);
  const tremble = (at.charge ** 3 * 2 + at.strain * 2.6) * (1 - at.open);
  const scale = (1 - 0.08 * at.charge - 0.14 * at.strain + 0.2 * kick + 0.1 * at.open) * (1 - 0.88 * at.suck);
  const x = tremble * Math.sin(time * 71);
  const y = Math.sin(time * 1.5) * 6 * (1 - at.charge) + tremble * Math.cos(time * 83);
  heart.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  heart.style.opacity = at.burst < 0 ? String(1 - at.suck ** 3) : "0";
  // Each beat nearly opens it.
  const angle = 13 * kick - 4 * at.strain + 64 * at.open;
  for (const band of heart.querySelectorAll<SVGPathElement>("[data-band]"))
    band.setAttribute("transform", `rotate(${band.dataset.band === "left" ? -angle : angle} ${HEART_TIP})`);
}

/** Flies out of the burst as pure light, swings once and cools down to its colours. */
function moveCard(
  card: HTMLElement | null,
  flash: HTMLElement | null,
  { burst }: ShowFrame,
  { x, y, dx, dy }: { x: number; y: number; dx: number; dy: number },
): void {
  if (!card || !flash) return;
  if (burst < 0) {
    card.style.opacity = "0";
    return;
  }
  const swing = Math.exp(-burst * 6.5) * Math.cos(burst * 11);
  const settled = 1 - Math.exp(-burst * 2.5);
  card.style.opacity = String(Math.min(1, burst * 14));
  card.style.transform = `translate(${dx}px, ${dy}px) rotateX(${22 * swing - y * 5 * settled}deg) rotateY(${x * 7 * settled}deg) scale(${1 - 0.62 * swing})`;
  flash.style.opacity = String(Math.min(1, Math.exp(-(burst - 0.16) * 5)));
}
