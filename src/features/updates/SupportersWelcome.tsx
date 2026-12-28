import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gift, Heart, IdCard, Palette } from "lucide-react";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { closeSettings } from "@/app/ui";
import { Button } from "@/components/Button";
import { useSession } from "@/features/auth/session";
import { DotHeading } from "@/features/home/DotHeading";
import { brandLine } from "@/features/supporters/brandLine";
import { CardPreview } from "@/features/supporters/CardPreview";
import { PALETTES } from "@/features/supporters/looks";
import { sample, wholeSet } from "@/features/supporters/samples";
import { heartUrl } from "@/features/supporters/SupporterHeart";
import { SoundControls } from "@/features/rewards/CaseControls";
import { soundsMuted } from "@/features/rewards/caseSounds";
import { useSettings } from "@/features/settings/settings";
import { createTip } from "@/features/wizard/tipStore";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import mark from "../../../assets/logo-mark.svg";
import { playShowSound, type ShowSound } from "./supporterSound";
import { SCENES, stage, startShow, type Show } from "./supporterShow";

const STORAGE_KEY = "supporters-welcome";

const tip = createTip({
  key: STORAGE_KEY,
  // The SIDEKICK theme's announcement, which goes on to the rest; it has no preview of its own here.
  next: (preview) => {
    if (!preview) void import("./SideKickThemeWelcome").then((m) => m.offerSideKickThemeWelcome());
  },
});

/** Right after the release notes of the update that brought SideKick Supporters, once. */
export const offerSupportersWelcome = tip.offer;
export const playSupportersWelcome = tip.play;

type Scene = keyof typeof SCENES;

const FACTS = [
  { icon: Heart, text: "A heart and a coloured name in chat" },
  { icon: IdCard, text: "Your own card when somebody clicks you" },
  { icon: Gift, text: "A box every day with another look" },
  { icon: Palette, text: "Plenty more looks, and new ones keep coming" },
];

const CARDS = [
  sample(811, wholeSet("dragon", "lava")),
  sample(402, wholeSet("koi", "ocean")),
  sample(214, wholeSet("samurai", "raspberry")),
  sample(402, { palette: "sidekick", background: "echo" }),
  sample(811, wholeSet("tiger", "sunset")),
  sample(402, wholeSet("king", "copper")),
  sample(402, { palette: "candy", background: "guilloche", ornament: "ring" }),
  sample(214, { palette: "ice", background: "bars", ornament: "wings" }),
  sample(214, wholeSet("crystal", "ice")),
];
/** How long a card stays in front. */
const TURN_MS = 3200;
/** The cards from the front one to the sides; those past the last lie hidden behind. */
const SPREAD = [
  { x: 0, y: 0, turn: 0, scale: 1, light: 1 },
  { x: 330, y: 34, turn: 6, scale: 0.8, light: 0.6 },
  { x: 590, y: 98, turn: 12, scale: 0.64, light: 0.32 },
];
/** A card with its frame, in px at its full size. */
const CARD_HEIGHT = 440;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function useWindowHeight(): number {
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const measure = () => setHeight(window.innerHeight);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return height;
}

/** The person's own card in one look after another, spread like a hand of cards. Before `out` they all sit in the middle, unseen. */
function Fan({ out, height }: { out: boolean; height: number }) {
  const user = useSession((s) => s.user);
  const [front, setFront] = useState(0);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!out || reducedMotion()) return;
    const timer = setInterval(() => {
      setSettled(true);
      setFront((at) => (at + 1) % CARDS.length);
    }, TURN_MS);
    return () => clearInterval(timer);
  }, [out]);
  const scale = height / CARD_HEIGHT;
  return (
    <div aria-hidden className="relative w-full" style={{ height }}>
      {/* The light of the card in front, in its colours. */}
      {CARDS.map(({ look }, i) => (
        <div
          key={look.background}
          className="absolute top-1/2 left-1/2 aspect-[1.7] h-[230%] -translate-1/2 transition-opacity duration-[1100ms]"
          style={{
            background: `radial-gradient(closest-side, color-mix(in srgb, ${PALETTES[look.palette].a} 30%, transparent), color-mix(in srgb, ${PALETTES[look.palette].b} 9%, transparent) 55%, transparent)`,
            opacity: out && i === front ? 1 : 0,
          }}
        />
      ))}
      {CARDS.map((card, i) => {
        const half = Math.floor(CARDS.length / 2);
        const at = ((i - front + CARDS.length + half) % CARDS.length) - half;
        const side = Math.sign(at);
        const spot = SPREAD[Math.abs(at)];
        const { x, y, turn, scale: size, light } = spot ?? { ...SPREAD[2]!, scale: 0.5, light: 0 };
        return (
          <div
            key={card.look.background}
            className="absolute inset-0 grid place-items-center motion-safe:transition-[transform,opacity,filter] motion-safe:duration-[950ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]"
            style={{
              transform: out ? `translate(${side * x * scale}px, ${y * scale}px) rotate(${side * turn}deg) scale(${size})` : "scale(0.1)",
              opacity: out && spot ? 1 : 0,
              filter: `brightness(${light})`,
              zIndex: 10 - Math.abs(at),
              transitionDelay: settled ? "0ms" : `${Math.abs(at) * 90}ms`,
            }}
          >
            <CardPreview supporter={card} name={user?.name ?? "NightOwl"} avatarUrl={user?.avatarUrl ?? null} scale={scale} />
          </div>
        );
      })}
    </div>
  );
}

let shows = 0;

/**
 * SideKick Supporters are here: dots from all over the window gather into the logo, it beats like a heart and becomes one, and out
 * of the heart fly cards with the person's own name. A click goes straight to the cards.
 */
function SupportersShow() {
  const [scene, setScene] = useState<Scene>(() => (reducedMotion() ? "cards" : "dots"));
  // A heading of its own each time, so that a replay writes it again.
  const [heading] = useState(() => `supporters-show-${++shows}`);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fanRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<Show | null>(null);
  const soundRef = useRef<ShowSound | null>(null);
  const [muted, setMuted] = useState(soundsMuted);
  const volume = useSettings((s) => s.caseVolume);
  const height = useWindowHeight();
  const fanHeight = Math.min(660, Math.max(220, height * 0.42));
  const ended = scene === "cards";

  const middle = stage(window.innerWidth, height);

  useEffect(() => {
    if (reducedMotion() || !canvasRef.current) return;
    showRef.current = startShow(canvasRef.current, mark, heartUrl(1, "sidekick", false), () => {
      const box = fanRef.current!.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    soundRef.current = playShowSound();
    const timers = (["logo", "heart", "inhale", "cards"] as const).map((next) =>
      setTimeout(() => setScene((now) => (now === "cards" ? now : next)), SCENES[next]),
    );
    return () => {
      timers.forEach(clearTimeout);
      showRef.current?.stop();
      soundRef.current?.dispose();
    };
  }, []);
  useEffect(() => soundRef.current?.applyVolume(), [muted, volume]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") tip.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Focus moves to the button once it shows; earlier it would scroll the hidden part into view.
  useEffect(() => {
    if (ended) mainRef.current?.focus({ preventScroll: true });
  }, [ended]);

  const skip = () => {
    if (ended) return;
    showRef.current?.skip();
    soundRef.current?.jump(SCENES.cards);
    setScene("cards");
  };
  /** Comes in once the cards are out, one part after another. */
  const enter = (delay: number) => ({
    className: cn(
      "motion-safe:transition-[opacity,translate] motion-safe:duration-700 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]",
      ended ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
    ),
    style: { transitionDelay: ended ? `${delay}ms` : "0ms" },
  });

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-escape-layer
      aria-label={t("Support the development of SideKick")}
      onClick={skip}
      className={cn(
        "fixed inset-0 z-[190] bg-[#050507] motion-safe:animate-[fade-in_400ms_ease-out]",
        ended ? "overflow-x-hidden overflow-y-auto" : "overflow-hidden",
      )}
    >
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 size-full" />
      {/* The title bar is covered; the window still moves by its top. */}
      <div data-tauri-drag-region className="fixed inset-x-0 top-0 z-10 h-14" />
      {!reducedMotion() && (
        <div className="fixed top-3 right-4 z-20 flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
          <SoundControls muted={muted} onMuted={setMuted} />
        </div>
      )}

      {(
        [
          ["logo", "SideKick is free. And it stays free."],
          ["heart", "Now you can support its development."],
        ] as const
      ).map(([at, line]) => (
        <p
          key={at}
          aria-hidden={scene !== at}
          className={cn(
            "pointer-events-none absolute inset-x-6 text-center font-display text-[clamp(1.75rem,4vw,3.25rem)] leading-tight font-semibold tracking-[-0.03em] text-balance text-paper transition-[opacity,translate,filter] ease-[cubic-bezier(0.32,0.72,0,1)]",
            scene === at ? "translate-y-0 opacity-100 blur-none duration-700" : "translate-y-5 opacity-0 blur-sm duration-300",
          )}
          style={{ top: middle.y + middle.size / 2 + 28, transitionDelay: scene === "heart" && at === "heart" ? "750ms" : "0ms" }}
        >
          {t(line)}
        </p>
      ))}

      <div
        className={cn(
          "relative flex min-h-full flex-col items-center justify-center px-8 py-6 text-center",
          !ended && "pointer-events-none",
        )}
        inert={!ended}
      >
        <div ref={fanRef} className="w-full">
          <Fan out={ended} height={fanHeight} />
        </div>
        {/* The room is kept: the heading is written only once it is its turn. */}
        <div className="mt-6 h-[calc(max(3.5rem,6vh)*1.25)] w-[min(1200px,92vw)]">
          {ended && <DotHeading id={heading} lines={[brandLine(t("Help build SideKick."))]} max="max(3.5rem, 6vh)" className="mx-auto" />}
        </div>
        <p {...enter(500)} className={cn("mt-2 max-w-[60ch] text-base leading-relaxed text-pretty text-mist", enter(0).className)}>
          {t(
            "Your support pays for developing the app, its servers and a steady supply of white Monster. SideKick stays free for everybody, and as a thank-you you get a heart, a coloured name and a card that others see.",
          )}
        </p>
        <ul {...enter(650)} className={cn("mt-6 flex flex-wrap justify-center gap-x-9 gap-y-2.5", enter(0).className)}>
          {FACTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-2.5 text-[0.875rem] text-paper">
              <Icon className="size-[18px] text-signal" strokeWidth={1.9} aria-hidden />
              {t(text)}
            </li>
          ))}
        </ul>
        <div {...enter(800)} className={cn("mt-7 flex items-center gap-3", enter(0).className)}>
          <Button variant="ghost" onClick={tip.close} className="px-5">
            {t("Later")}
          </Button>
          <Button
            ref={mainRef}
            variant="primary"
            className="px-7"
            onClick={() => {
              tip.leave();
              closeSettings();
              window.location.hash = "/support";
            }}
          >
            {t("See what you get")}
          </Button>
        </div>
        <p {...enter(950)} className={cn("mt-4 text-xs text-fog", enter(0).className)}>
          {t("You find it any time under the heart in the title bar.")}
        </p>
      </div>
    </div>,
    document.body,
  );
}

export function SupportersWelcome() {
  return tip.useOpen() ? <SupportersShow /> : null;
}

mountLazyOverlay("supporters-welcome", SupportersWelcome);
